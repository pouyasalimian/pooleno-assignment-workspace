# Matching engine and order queues

This document describes the current implementation in `order-service`, including the price-time rules, in-memory data structures, matching lifecycle, recovery behavior, and practical limits. It is intended to explain what the code does today; it does not describe features such as market orders, cancellation, replacement, or time-in-force policies, which are not implemented.

## 1. The model: one book per market

An `OrderBook` represents one market, such as `BTC-USD`. It owns two independent sides:

- **Bids** contain resting buy orders. The highest price has priority.
- **Asks** contain resting sell orders. The lowest price has priority.

Each side contains price levels. A level represents one canonical price and holds the orders at that exact price in FIFO order. The conceptual structure is:

```text
BTC-USD order book
├── Bids (best first: high to low)
│   ├── 101.00 → [buy-17, buy-23]
│   └── 100.00 → [buy-09]
└── Asks (best first: low to high)
    ├── 102.00 → [sell-12, sell-20]
    └── 104.00 → [sell-05]
```

The order inside brackets is the queue order. For bids, `101.00` is considered before `100.00`; within the `101.00` level, `buy-17` is considered before `buy-23`. For asks, `102.00` is considered before `104.00`; within `102.00`, `sell-12` comes before `sell-20`.

The book also keeps an order-id index for fast lookup. This index points to active orders only: a fully filled order is removed from the live book, while its durable order and trade records remain in PostgreSQL.

## 2. Price-time priority

The matching rule is **price first, then arrival order at that price**:

1. Select the best opposing price: lowest ask for an incoming buy, highest bid for an incoming sell.
2. If several resting orders have that same price, select the oldest queue entry first.
3. Continue to the next order or price level only after earlier eligible liquidity has been consumed.

This is price-time priority. The incoming order does not jump ahead of an older order at an equal price. A partially filled resting order stays at the head of its FIFO queue with its reduced remaining quantity, preserving its original priority. A new incoming order that has a remainder joins the tail of the queue at its own limit price.

### What determines arrival order?

During normal operation, FIFO order is the order in which orders are enqueued by successful placements. Requests for the same market are serialized by the in-process market lock, so one placement finishes planning, persisting, and applying before the next placement for that market enters this critical section.

On restart, queue order is reconstructed deterministically by `createdAt`, then order `id` for equal timestamps. Consequently, `id` is a recovery tie-breaker, not a live matching priority rule. If distinct orders have exactly the same persisted timestamp, this deterministic fallback may not reproduce their precise pre-crash insertion order unless the IDs encode that order. The current schema does not persist a separate monotonically increasing queue sequence.

## 3. Price and quantity representation

`Price` and `Quantity` parse decimal strings into scaled `bigint` units with eight fractional decimal places. For example, `12.5` and `12.50000000` have the same integer representation and the same canonical price key. A price-level map therefore does not create separate levels for equivalent decimal spellings.

Comparisons and execution quantities use integer units; they do not rely on JavaScript floating-point arithmetic. Inputs must be positive decimal strings, without signs or exponent notation, with at most eight fractional digits and at most 30 integer digits. The formatter removes trailing fractional zeroes for display.

## 4. Data structures and responsibilities

| Type                     | Responsibility                                                | Key behavior                                               |
| ------------------------ | ------------------------------------------------------------- | ---------------------------------------------------------- |
| `OrderBook`              | Owns both sides, market identity, version, and order-id index | Validates and applies plans; restores active orders        |
| `PriceSide`              | Owns all price levels for one market and one side             | Map provides price lookup; heap exposes the best level     |
| `BinaryHeap<PriceLevel>` | Orders levels by best price                                   | Max-heap comparator for bids; min-heap comparator for asks |
| `PriceLevel`             | Holds one normalized price and its queue                      | Rejects orders at any other price                          |
| `FifoQueue<Order>`       | Maintains arrival order at one price                          | Linked head/tail; enqueue, peek, and dequeue are O(1)      |
| `Map<string, Order>`     | Indexes active orders by ID in a book                         | `getOrder(id)` is expected O(1)                            |

The side's price map is keyed by the canonical `Price.key`. The heap and map intentionally have different jobs: the map finds a level at a known price, while the heap finds the best price without scanning all levels. Empty levels are removed from both structures so the heap root always refers to a non-empty level.

The binary heap does not store orders directly. This matters: FIFO ordering is kept by the queue at a level, while price priority is kept by the heap. A trade can therefore consume one order without rearranging the other price levels.

The references between the structures look like this. The price map and heap both refer to the same `PriceLevel` objects; a level owns the FIFO queue; the order-id map provides a second index to active `Order` objects in those queues.

```mermaid
flowchart LR
    REG[OrderBookRegistry<br/>Map market to OrderBook] --> BOOK[OrderBook<br/>one market]
    BOOK --> INDEX[ordersById<br/>Map id to active Order]
    BOOK --> BID[Bid PriceSide]
    BOOK --> ASK[Ask PriceSide]
    BID --> BMAP[levelsByPrice Map]
    BID --> BHEAP[BinaryHeap<br/>max-heap]
    ASK --> AMAP[levelsByPrice Map]
    ASK --> AHEAP[BinaryHeap<br/>min-heap]
    BMAP --> BL[PriceLevel<br/>price 101]
    BHEAP --> BL
    AMAP --> AL[PriceLevel<br/>price 102]
    AHEAP --> AL
    BL --> BQ[FifoQueue<br/>head and tail]
    AL --> AQ[FifoQueue<br/>head and tail]
    BQ --> BN[QueueNode<br/>Order reference]
    AQ --> AN[QueueNode<br/>Order reference]
    BN --> BO[Order<br/>BUY, remaining quantity]
    AN --> AO[Order<br/>SELL, remaining quantity]
    INDEX -. indexes same active order .-> BO
    INDEX -. indexes same active order .-> AO
```

The sketch shows one price level per side for readability; production books can have many levels and queue nodes. Each `QueueNode` links to the next node, so appending and removing the head do not shift an array. The map and heap do not each own copies of an order: they share the level reference, and the order index points at the same active `Order` object held by the queue.

## 5. How an incoming limit order matches

Only `LIMIT` orders currently exist. The incoming order's limit price is the worst price it is willing to accept. A buy may pay the ask price or less; a sell may receive the bid price or more. The incoming order can consume multiple resting orders and multiple price levels, but it cannot execute beyond its own limit.

The `MatchingEngine.plan` flow is:

1. Verify the incoming order belongs to the book's market, is new and open, has all of its original quantity remaining, and its ID is not already in the book.
2. Select the opposing side: an incoming buy examines asks; an incoming sell examines bids.
3. Iterate opposing price levels in best-first order. Stop if the incoming order has no remaining quantity or if the current best level does not cross its limit.
4. At each crossing level, inspect orders FIFO. For each resting order, execute the smaller of the incoming remainder and the resting remainder.
5. Create an updated immutable order value for each affected order and one `Trade` for each resting order touched. Each trade executes at that resting order's price.
6. If the incoming order still has quantity after all eligible liquidity is exhausted, mark it as resting. Its remainder will later be queued at its original limit price.
7. Return a `MatchingPlan`; do not mutate the live book during this calculation.

The crossing conditions are:

| Incoming order      | Resting price is eligible when |
| ------------------- | ------------------------------ |
| Buy with limit `B`  | Ask price `A <= B`             |
| Sell with limit `S` | Bid price `B >= S`             |

If the best opposing price does not cross, no worse price can cross either: asks are ordered upward, and bids are ordered downward. Matching can stop immediately. For example, a buy limit of `101` can consume asks at `100` and `101`, but stops before an ask at `102`.

### Execution price and quantity

The execution price is the **resting order's price**, not the incoming order's limit. A buy limit of `101` matching a resting ask at `99` trades at `99`. If it then reaches an ask at `100`, that trade executes at `100`.

The execution quantity for one resting order is:

```text
min(incoming remaining quantity, resting remaining quantity)
```

The resting and incoming orders are updated by that same amount. If the resting order reaches zero, it becomes `FILLED` and leaves the book. Otherwise it becomes `PARTIALLY_FILLED` and remains in its original queue position. The incoming order becomes `FILLED` at zero remainder, `PARTIALLY_FILLED` when some but not all quantity executed, or stays `OPEN` if none executed. A non-filled incoming order rests if any quantity remains.

### Worked example

Suppose the ask side is:

```text
100 → ask-A: 2 units, ask-B: 3 units
101 → ask-C: 4 units
```

An incoming buy limit of `101` for `6` units produces these executions:

| Trade order | Resting order | Price | Quantity | Outcome for resting order                    |
| ----------- | ------------- | ----: | -------: | -------------------------------------------- |
| 1           | ask-A         |   100 |        2 | Filled and removed                           |
| 2           | ask-B         |   100 |        3 | Filled and removed                           |
| 3           | ask-C         |   101 |        1 | Partially filled; 3 remain at the queue head |

The incoming buy is filled, so it does not rest. `ask-C` remains ahead of any later orders at `101`. An ask at `102` is not examined for execution because it is outside the buy limit.

If the incoming buy instead requested `10` units, it would execute all `9` available units, then rest with `1` remaining at its original buy limit price `101` on the bid side.

## 6. Full data-flow diagram

This diagram connects the request path to the in-memory structures and durable writes. The `MatchingPlan` is the boundary between calculation and mutation: its changes are prepared while the live book remains untouched.

```mermaid
flowchart TD
    A[Place order request] --> B[Acquire lock for market]
    B --> C[Find or create market OrderBook]
    C --> D[MatchingEngine.plan]

    subgraph BOOK[OrderBook for one market]
      direction TB
      IDX[ordersById Map<br/>order id to active Order]
      BID[Bid PriceSide<br/>levelsByPrice Map + max heap]
      ASK[Ask PriceSide<br/>levelsByPrice Map + min heap]
      BQ[Bid PriceLevel<br/>price to FIFO queue]
      AQ[Ask PriceLevel<br/>price to FIFO queue]
      BID --> BQ
      ASK --> AQ
    end

    C -. reads .-> BOOK
    D -. reads opposing heap levels .-> BOOK
    D --> P[Immutable MatchingPlan<br/>updated order + resting changes + trades]
    P --> TX[PostgreSQL unit of work]
    TX --> O[Persist incoming order]
    TX --> R[Persist changed resting orders]
    TX --> T[Persist trades]
    TX --> E[Persist accepted-order outbox event]
    O --> COMMIT[Transaction commits]
    R --> COMMIT
    T --> COMMIT
    E --> COMMIT
    COMMIT --> APPLY[Apply committed plan to OrderBook]
    APPLY --> BOOK
    APPLY --> RESPONSE[Return order and trades]
    RESPONSE --> UNLOCK[Release market lock]
```

The persistent writes happen before `OrderBook.apply`. A database failure prevents apply, so the in-memory queues continue to represent the previously committed state. The lock is held across planning, transaction commit, and apply, preventing another placement for this market from invalidating the plan in between.

## 7. Order and queue state machines

There are two related but different notions of state: an order's **business status** and whether it is **currently present in a live queue**. `OPEN` and `PARTIALLY_FILLED` orders with a positive remainder are queued. `FILLED` orders are durable records but are removed from the live book.

```mermaid
stateDiagram-v2
    [*] --> OPEN: New limit order
    OPEN --> OPEN: No match; full quantity rests
    OPEN --> PARTIALLY_FILLED: Some quantity executes; remainder rests
    OPEN --> FILLED: Entire quantity executes immediately
    PARTIALLY_FILLED --> PARTIALLY_FILLED: Later partial execution
    PARTIALLY_FILLED --> FILLED: Remaining quantity executes
```

Business status is separate from **queue membership**. A `FILLED` order remains a durable database record but is absent from the live book. Queue membership changes as follows:

```mermaid
stateDiagram-v2
    [*] --> NotQueued: Incoming order is being planned
    NotQueued --> Queued: Transaction commits and remainder is positive
    NotQueued --> NotQueued: Transaction commits and order is FILLED
    Queued --> Queued: Partial fill replaces queue head in place
    Queued --> NotQueued: Fill consumes final remaining quantity
```

If an incoming order executes some but not all of its quantity, its resulting status is `PARTIALLY_FILLED` and its remainder enters the tail of the queue at the incoming limit price. If it executes nothing, the original `OPEN` order enters that queue. A resting order that is partially filled remains at its current head position; it does not move to the tail. Cancellation and amendment transitions are omitted because they are not implemented.

## 8. End-to-end trace: the exact contents of each structure

The following example starts with this `BTC-USD` book. Prices and quantities are shown in readable decimal form; the runtime stores the values as scaled integer units.

```text
Bids: 99 → [BID-X: 1]
Asks: 100 → [ASK-A: 2, ASK-B: 3], 101 → [ASK-C: 4], 102 → [ASK-D: 2]
Incoming: BUY 11 @ limit 101 (id BUY-NEW)
```

The incoming buy can trade at `100` and `101`, but cannot trade at `102`. The expected executions are `ASK-A` for 2, `ASK-B` for 3, and `ASK-C` for 4. That consumes 9 units; 2 units of the incoming buy remain and rest at its limit price of `101`.

### Before planning

| Structure               | Contents before the request is planned                                                                |
| ----------------------- | ----------------------------------------------------------------------------------------------------- |
| `OrderBookRegistry`     | `BTC-USD → book`                                                                                      |
| `OrderBook.ordersById`  | `BID-X → 1@99`, `ASK-A → 2@100`, `ASK-B → 3@100`, `ASK-C → 4@101`, `ASK-D → 2@102`                    |
| Bid `levelsByPrice` map | `99 → BidLevel(99)`                                                                                   |
| Bid max-heap            | One level; root/best is `99`                                                                          |
| Bid level FIFO          | `99: [BID-X remaining 1]`                                                                             |
| Ask `levelsByPrice` map | `100 → AskLevel(100)`, `101 → AskLevel(101)`, `102 → AskLevel(102)`                                   |
| Ask min-heap            | Three levels; root/best is `100` (the heap's backing array is not a fully sorted list)                |
| Ask level FIFO queues   | `100: [ASK-A remaining 2, ASK-B remaining 3]`; `101: [ASK-C remaining 4]`; `102: [ASK-D remaining 2]` |
| Book version            | `v5` in this example, after five active orders were restored                                          |

The `ASK-A` and `ASK-B` entries are separate `Order` objects in one linked FIFO queue. The heap contains three **price levels**, not four ask orders.

### Planning: read and build a plan without changing the book

The incoming order is new, open, and has all 11 units remaining. `MatchingEngine` chooses the ask side and enumerates its price levels best-first. The book stays at version `v5` throughout this section.

| Visit | Level/queue head                    | Crossing check    | Execution                    | Incoming remainder | Planned resting-order result |
| ----: | ----------------------------------- | ----------------- | ---------------------------- | -----------------: | ---------------------------- |
|     1 | Ask level `100`, `ASK-A` has 2      | `100 <= 101`, yes | Trade 2 at 100               |                  9 | `ASK-A`: 2 → 0, `FILLED`     |
|     2 | Same level `100`, now `ASK-B` has 3 | `100 <= 101`, yes | Trade 3 at 100               |                  6 | `ASK-B`: 3 → 0, `FILLED`     |
|     3 | Ask level `101`, `ASK-C` has 4      | `101 <= 101`, yes | Trade 4 at 101               |                  2 | `ASK-C`: 4 → 0, `FILLED`     |
|     4 | Ask level `102`                     | `102 <= 101`, no  | Stop; do not inspect `ASK-D` |                  2 | No change to `ASK-D`         |

During planning, the live structures are still exactly as they were before planning: both price maps, both heaps, every queue, and `ordersById` still contain `ASK-A`, `ASK-B`, and `ASK-C`. The engine creates new immutable order values for the planned updates; it does not mutate the old queued objects.

The resulting plan is conceptually:

```text
MatchingPlan {
  bookIdentity: this BTC-USD book
  bookVersion: v5
  updatedIncomingOrder: BUY-NEW, original 11, remaining 2, PARTIALLY_FILLED
  incomingRests: true
  restingOrderChanges: [
    ASK-A: remaining 2 -> 0, FILLED
    ASK-B: remaining 3 -> 0, FILLED
    ASK-C: remaining 4 -> 0, FILLED
  ]
  trades: [
    BUY-NEW <-> ASK-A, price 100, quantity 2
    BUY-NEW <-> ASK-B, price 100, quantity 3
    BUY-NEW <-> ASK-C, price 101, quantity 4
  ]
}
```

The order ID index does not contain `BUY-NEW` yet. The plan itself holds the prospective updated `Order`, its resting-order changes, and its trades; it is not another order-book queue.

### Persist the plan

The use case asks the PostgreSQL unit of work to atomically:

1. create `BUY-NEW` as `PARTIALLY_FILLED`, original quantity 11, remaining quantity 2;
2. save `ASK-A`, `ASK-B`, and `ASK-C` as filled;
3. insert the three trades;
4. insert the accepted-order outbox event.

If any write fails, the database transaction rolls back and `OrderBook.apply` is not called. All the in-memory structures therefore remain at their original state. After commit, apply proceeds against the same `v5` book used to calculate the plan.

### Applying the committed plan to the structures

The plan has already been checked against the book identity, version, order identities, queue-head order, and trade quantities. The side operations then occur in price-time order:

| Apply operation            | Ask map and heap effect                             | FIFO effect                                | `ordersById` effect |
| -------------------------- | --------------------------------------------------- | ------------------------------------------ | ------------------- |
| Remove filled `ASK-A`      | Level 100 remains indexed and in heap               | Level 100 becomes `[ASK-B]`                | Delete `ASK-A`      |
| Remove filled `ASK-B`      | Level 100 is now empty; remove it from map and heap | Level 100 is removed                       | Delete `ASK-B`      |
| Remove filled `ASK-C`      | Level 101 is now empty; remove it from map and heap | Level 101 is removed                       | Delete `ASK-C`      |
| Add the incoming remainder | Create bid level 101 in the map and max-heap        | Bid level 101 gets `[BUY-NEW remaining 2]` | Add `BUY-NEW`       |

The final state is:

```text
Bids (max-heap best first):
  levelsByPrice: { 99 → BidLevel(99), 101 → BidLevel(101) }
  priority order: 101, 99
  FIFO 101: [BUY-NEW remaining 2, PARTIALLY_FILLED]
  FIFO 99:  [BID-X remaining 1, OPEN]

Asks (min-heap best first):
  levelsByPrice: { 102 → AskLevel(102) }
  priority order: 102
  FIFO 102: [ASK-D remaining 2, OPEN]

ordersById: { BID-X, BUY-NEW, ASK-D }
book version: v6
```

Notice that `BUY-NEW` is on the bid side at its original limit `101`, even though its executions occurred at the resting ask prices `100` and `101`. The ask-side 100 and 101 levels no longer exist because their last orders were filled. The next best ask is now `102`, so the book no longer crosses: best bid `101` is below best ask `102`.

### Same book, smaller incoming quantity: partial resting order

If the incoming buy were for 8 units instead of 11, `ASK-A` and `ASK-B` would still fill for 2 and 3, and `ASK-C` would execute for 3 of its 4. In that plan, `ASK-C` becomes `PARTIALLY_FILLED` with 1 remaining. When applied, the level 101 queue changes from `[ASK-C remaining 4]` to `[ASK-C remaining 1]` by replacing the head in place. It does not dequeue `ASK-C`, remove the level, or change `ASK-C`'s priority. The incoming buy is fully filled, so `BUY-NEW` is never added to the bid map, bid heap, bid queue, or `ordersById`.

## 9. Why planning is separate from applying

`MatchingEngine.plan` is a read-only calculation over the current book. The application use case runs under a per-market lock, asks the engine for a plan, then commits the database effects in one PostgreSQL unit of work:

- create the incoming order with its resulting status and remainder;
- save updated resting orders;
- save generated trades;
- create the `ORDER_ACCEPTED` outbox event.

Only after the transaction commits does `OrderBook.apply` update the in-memory queues and order index. If persistence fails, the live book has not been changed by planning and can continue serving the prior state. This ordering keeps in-memory state aligned with committed state under the single-process ownership model.

The plan captures the book's identity and revision. On apply, the book checks that the plan came from this exact book and that its revision has not changed. It validates that all changed resting orders are still the expected queue heads and that the changes and trades agree. A plan computed against a different or changed book is rejected as stale before queue mutation.

After validation, applying a plan removes filled queue heads, replaces a partially filled queue head in place, prunes empty levels, updates the order-id index, and enqueues the incoming remainder if it rests. The book revision increments after a successful restore or plan application.

## 10. Queue lifecycle and active orders

The book contains orders that can still participate in matching. Fully filled orders are not active and are not restored. There is no cancellation or amend endpoint in the current implementation, so the current runtime lifecycle is primarily:

```text
New order
   ├── no execution, remainder rests ──> OPEN in a price queue
   ├── partial execution, remainder rests ──> PARTIALLY_FILLED in a price queue
   └── fully executed ──> FILLED, absent from the live book

Resting OPEN/PARTIALLY_FILLED order
   ├── later partial execution ──> updated at same FIFO position
   └── later full execution ──> removed from queue and active-order index
```

The order's original `quantity` remains unchanged. Matching reduces `remainingQuantity`; it does not create a new order with a smaller original quantity. Persisted trades retain the execution amounts, and the order status reflects how much of its original quantity remains.

## 11. Rebuilding after process restart

The live book is in memory, so the API process reconstructs it from persisted active orders before it accepts traffic. The bootstrap loads all active orders, sorts them by market, then by `createdAt`, then by `id`, creates one `OrderBook` per market, and restores the orders in that order. `OrderBookReadiness` becomes ready only after rebuilding completes.

Reconstruction is important for correctness after a crash. For example, a database transaction may commit the order/trade changes while the process stops before its in-memory `apply` call. On restart, persisted active orders rebuild the book from the committed state. Filled orders are omitted because they have no remaining liquidity.

The order-book query endpoint returns price levels in best-first order. It aggregates each level's remaining quantity and order count; it does not expose individual orders or their queue positions.

## 12. Concurrency and deployment boundary

The lock is per market and in-process. It serializes competing placements for the same market within this service instance, while placements for different markets can proceed independently. The in-memory registry and lock do not coordinate multiple API replicas. Running multiple independent matching owners for the same market can cause each process to match against a different book and can create conflicting writes.

The supported deployment assumption is one active matching owner per market. Horizontal scaling requires an explicit ownership/coordination design, such as market partitioning with a single writer, distributed locking plus safe versioning, or another authoritative matching service. A database transaction alone does not synchronize separate in-memory books.

## 13. Complexity

Let `P` be the number of price levels on a side, `L` the number of levels visited by a matching plan, `M` the number of resting orders touched, `K` the number of price levels emptied, and `N` the number of orders restored.

| Operation                              | Complexity            | Notes                                                       |
| -------------------------------------- | --------------------- | ----------------------------------------------------------- |
| Read the best level/order              | O(1)                  | Heap root, then queue head                                  |
| Append to an existing price queue      | Expected O(1)         | Price map lookup plus linked-queue append                   |
| Add a new price level                  | O(log P)              | Map insertion plus heap push                                |
| Dequeue one order at a level           | O(1)                  | Linked FIFO head removal                                    |
| Remove an emptied best level           | O(log P)              | Heap root removal plus map deletion                         |
| Enumerate `L` levels in priority order | O(L log L)            | Auxiliary heap cursor; live heap is not mutated             |
| Inspect/touch `M` resting orders       | O(M)                  | One plan change and trade per touched resting order         |
| Restore `N` active orders              | O(N log P) worst case | Each restored order may introduce a new level               |
| Assert internal consistency            | O(P + N)              | Explicit test/development check; not on the normal hot path |

The priority cursor means matching complexity includes the cost of ordering the visited heap levels: O(L log L + M). In a crossing match, all fully consumed levels are emptied, and there can be at most one additional partially consumed or first non-crossing level. Thus `L <= K + 1`; if no level empties, at most the first eligible/best level needs inspection before the match stops. Inserting a resting incoming order at a new level adds O(log P).

The general `BinaryHeap.remove(value)` performs a linear search before heap repair, O(P + log P). Normal matching removes the current best level through root removal, so arbitrary heap removal is not in the ordinary match path.

## 14. Invariants enforced by the implementation

The key invariants are checked at the boundaries where the structures are changed:

- A book contains exactly one market, and each side contains exactly one order side.
- Every order in a price level has the same canonical price as that level.
- No filled or zero-remainder order is queued.
- A price level is present in both the side map and heap while non-empty, and in neither after it empties.
- Queue order is FIFO; a partial fill replaces the head without moving it.
- Each active order ID occurs once in the book and resolves to the exact order object in its queue.
- A matching plan belongs to the same book revision and follows current price-time priority.
- Every generated trade corresponds to one resting-order update; trade quantity equals the order quantity reduction.
- Total matched quantity equals the incoming order's original quantity minus its final remainder.

`assertConsistent` performs a full map/heap/queue/order-index check and is intended for tests or diagnostics. It is not automatically run after every production order because it scans the complete book.

## 15. Implementation map

- `order-service/src/domain/matching/matching-engine.ts` — crossing rules, execution order, trade and update planning.
- `order-service/src/domain/matching/matching-plan.ts` — immutable plan result.
- `order-service/src/domain/matching/order-book.ts` — book ownership, validation, restore, plan application, and order index.
- `order-service/src/domain/matching/price-side.ts` — per-side price map, heap, and level lifecycle.
- `order-service/src/domain/matching/price-level.ts` and `fifo-queue.ts` — per-price arrival queue.
- `order-service/src/domain/matching/binary-heap.ts` — price priority and non-mutating priority cursor.
- `order-service/src/application/orders/place-order.use-case.ts` — lock, transaction, then in-memory apply sequence.
- `order-service/src/application/orders/rebuild-order-books.service.ts` — active order loading and queue reconstruction.
- `order-service/src/presentation/orders/order-book.controller.ts` — aggregated order-book response.

Matching behavior is covered by the unit specs beside these domain classes and by the placement/rebuild use-case specs.
