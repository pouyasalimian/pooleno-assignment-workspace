# Pooleno --- Implementation Plan

## Senior Backend Developer (Node.js / TypeScript) Code Challenge

**Document type:** Agent-ready implementation plan\
**Status:** Approved technical direction; implementation must proceed
phase by phase\
**Primary goal:** Build a small, reliable, well-tested order-processing
backend that demonstrates strong engineering quality without turning the
challenge into a production exchange.

------------------------------------------------------------------------

## 1. How to use this plan

This document is the implementation contract for the coding agent.

1.  Implement **one phase at a time**, in the order defined below.
2.  Before starting a phase, read its objective, scope, deliverables,
    and acceptance criteria.
3.  Do not silently change an architectural decision. If a decision
    appears unsafe or impractical, explain the issue and propose an
    alternative before implementing it.
4.  Keep the product deliberately small. The evaluation is about
    algorithmic thinking, code quality, Kafka fundamentals, reliable
    asynchronous processing, and system design.
5.  After completing a phase:
    -   run formatting, linting, type-checking, and the relevant tests;
    -   report changed files and important decisions;
    -   report commands run and their results;
    -   list known limitations;
    -   stop and wait for review before proceeding to the next phase.
6.  Do not implement future phases early, except for minimal interfaces
    required by the current phase.
7.  Do not add unrelated features such as authentication, wallets,
    deposits, withdrawals, real exchange connectivity, admin panels, or
    a frontend.

### Review workflow

The human reviewer will review each phase before authorizing the next
one. A phase is complete only when its acceptance criteria pass and the
reviewer approves it.

------------------------------------------------------------------------

## 2. Assignment requirements

The implementation must satisfy every requirement in the supplied
Pooleno PDF:

### 2.1 Order processing

-   Provide an API that receives and validates buy and sell orders.
-   Implement a simplified matching algorithm supporting:
    -   price priority;
    -   FIFO ordering at the same price;
    -   partial execution.
-   Explain the data structures and time complexity of important
    operations.

### 2.2 Asynchronous processing with Kafka

-   Publish an order event to Kafka when an order is accepted.
-   Implement a Kafka consumer that processes events and calls a mock
    external API.
-   Handle:
    -   failed external API calls;
    -   retries;
    -   duplicate messages;
    -   consumer failures.
-   Explain offset management and processing guarantees.

### 2.3 System design and reliability

-   Prevent an accepted order's event from being lost if the application
    crashes after saving the order.
-   Explain consumer scaling and how ordering is preserved where
    required.
-   Explain Kubernetes-readiness considerations, including:
    -   graceful shutdown;
    -   health checks;
    -   reliable process behavior.

### 2.4 Deliverables

-   Source code.
-   README with local setup and run instructions.
-   Automated tests for matching and asynchronous processing.
-   A concise architecture/design document describing architecture,
    algorithm complexity, and key decisions.

### 2.5 Setup constraints

-   Use Docker Compose to run Kafka locally.
-   The external API may be mocked; no real exchange integration is
    needed.
-   A single codebase with separate API and consumer modules is
    acceptable.
-   Multiple independently deployed microservices are not required.
-   Kubernetes manifests are not required; deployment considerations
    belong in documentation.

------------------------------------------------------------------------

## 3. Approved architecture and technology decisions

These decisions are fixed unless the reviewer explicitly approves a
change.

  Concern                    Decision
  -------------------------- --------------------------------------------
  Language                   TypeScript
  Runtime                    Node.js
  Application style          Modular Monolith
  Code organization          Clean Architecture / dependency inversion
  ORM                        **Prisma**
  Database                   PostgreSQL
  Message broker             Kafka
  Event reliability          Transactional Outbox
  Delivery guarantee         At-least-once
  Duplicate handling         Idempotent consumer
  Matching data structures   Heaps + FIFO queues + HashMaps
  Runtime processes          Three runnable processes from one codebase
  External integration       Mock HTTP API
  Local infrastructure       Docker Compose
  Tests                      Unit, integration, and end-to-end tests

### 3.1 Three runtime processes

Build one repository and one deployable codebase, but provide three
process entry points:

1.  **API process**
    -   Accepts and validates HTTP requests.
    -   Executes order placement and matching.
    -   Persists order/trade changes and outbox events.
    -   Serves read endpoints.
2.  **Outbox publisher process**
    -   Finds unpublished outbox records in PostgreSQL.
    -   Publishes them to Kafka.
    -   Marks successfully published records.
    -   Retries transient publication failures.
3.  **Kafka consumer process**
    -   Consumes accepted-order events.
    -   Calls the mock external API.
    -   Handles retries and duplicate delivery.
    -   Commits Kafka offsets only after a durable outcome.

These are separate runtime processes, not separately designed
microservices. They share domain and application code.

### 3.2 Clean Architecture boundaries

Use dependency direction toward the domain.

-   **Domain:** order and trade concepts, matching rules, order book,
    domain errors, domain policies. No NestJS/Fastify/Express, Prisma,
    Kafka, or HTTP dependencies.
-   **Application:** use cases, orchestration, and ports/interfaces
    required by use cases.
-   **Infrastructure:** Prisma repositories, PostgreSQL transaction
    handling, Kafka adapters, outbox publisher, mock API client, logging
    and metrics adapters.
-   **Presentation:** HTTP controllers/routes, request DTOs, validation,
    response mapping, and exception mapping.
-   **Bootstrap:** process-specific composition roots and dependency
    wiring.

The domain must not import infrastructure or presentation modules.

### 3.3 Suggested project structure

Adapt naming to the selected HTTP framework, but preserve the
boundaries.

``` text
src/
├── domain/
│   ├── order/
│   │   ├── entities/
│   │   ├── value-objects/
│   │   ├── enums/
│   │   └── errors/
│   ├── trade/
│   └── matching/
│       ├── matching-engine.ts
│       ├── order-book.ts
│       ├── price-level.ts
│       ├── binary-heap.ts
│       └── matching-types.ts
├── application/
│   ├── orders/
│   │   ├── commands/
│   │   ├── queries/
│   │   └── use-cases/
│   ├── trades/
│   ├── outbox/
│   └── ports/
├── infrastructure/
│   ├── persistence/
│   │   ├── prisma/
│   │   ├── repositories/
│   │   └── transaction/
│   ├── messaging/
│   │   └── kafka/
│   ├── outbox/
│   ├── external-api/
│   └── observability/
├── presentation/
│   └── http/
│       ├── controllers/
│       ├── dto/
│       ├── routes/
│       └── error-handling/
├── bootstrap/
│   ├── api.ts
│   ├── outbox-worker.ts
│   └── kafka-consumer.ts
└── shared/
    ├── config/
    ├── errors/
    └── types/

prisma/
├── schema.prisma
└── migrations/

tests/
├── unit/
├── integration/
└── e2e/

docker/
README.md
ARCHITECTURE.md
IMPLEMENTATION_PLAN.md
docker-compose.yml
.env.example
```

Avoid creating empty folders or abstractions without a concrete use.

------------------------------------------------------------------------

## 4. Product and domain scope

Keep the exchange simulation minimal.

### 4.1 Supported concepts

-   A market, for example `BTC-USD`.
-   A buy or sell limit order.
-   An order book per market.
-   One or more trades generated when orders match.
-   An accepted-order event sent asynchronously to an external mock API.

### 4.2 Order fields

At minimum:

-   `id`
-   `market`
-   `side`: `BUY` or `SELL`
-   `type`: `LIMIT` (only limit orders are required for this simplified
    scope)
-   `price`
-   `quantity`
-   `remainingQuantity`
-   `status`
-   `createdAt`
-   `updatedAt`

Recommended statuses:

-   `OPEN`: accepted and resting with full remaining quantity.
-   `PARTIALLY_FILLED`: some quantity executed; some remains.
-   `FILLED`: no remaining quantity.
-   `CANCELLED`: optional only if cancellation is implemented;
    cancellation is not required by the assignment.

Do not introduce market orders unless the reviewer asks for them.

### 4.3 Trade fields

At minimum:

-   `id`
-   `market`
-   `buyOrderId`
-   `sellOrderId`
-   `price`
-   `quantity`
-   `createdAt`

**Execution-price assumption:** If a trade occurs between an incoming
order and a resting order, execute at the resting order's price. This is
a conventional limit-order-book rule, but it is an implementation
assumption rather than a requirement stated in the assignment. Document
it and test it.

### 4.4 Explicit non-goals

-   Real exchange integration.
-   Real asset custody or wallet balances.
-   Deposits, withdrawals, or settlement.
-   User accounts and authentication.
-   Market orders, stop orders, derivatives, or advanced order types.
-   Full exchange-grade market data distribution.
-   Distributed matching across multiple machines.
-   Kubernetes manifests.

------------------------------------------------------------------------

# 5. Data structures and matching algorithm

This is a central evaluation area. The implementation and documentation
must explain both correctness and complexity.

## 5.1 Order book layout

Maintain one order book per market.

Each market has two independent sides:

-   **Buy side (bids):** highest price has priority.
-   **Sell side (asks):** lowest price has priority.

Each side contains:

1.  A heap of price levels.
2.  A FIFO queue of orders at each price.
3.  A HashMap from normalized price to its price level.

Conceptual layout:

``` text
OrderBook(market)
├── bids: PriceSide(max-heap)
│   ├── heap: [price levels, highest price at root]
│   └── levelsByPrice: Map<PriceKey, PriceLevel>
└── asks: PriceSide(min-heap)
    ├── heap: [price levels, lowest price at root]
    └── levelsByPrice: Map<PriceKey, PriceLevel>

PriceLevel
├── price
├── FIFO queue
└── order count / queue metadata
```

A `PriceLevel` stores all resting orders with exactly the same
normalized price. Orders enter at the tail and are matched from the
head.

## 5.2 Why these data structures

### Heap

The heap makes the best price immediately available.

-   Buy side: max-heap; root is the highest bid.
-   Sell side: min-heap; root is the lowest ask.
-   Peek best price: `O(1)`.
-   Insert a new price level: `O(log P)`.
-   Remove an empty best price level: `O(log P)`.

`P` means the number of distinct active price levels on that side, not
the number of orders.

Implement a small generic binary heap if a suitable dependency is not
justified. It must support a comparator and must be tested
independently.

### FIFO queue per price

A queue preserves time priority among orders at the same price.

-   Append a new order at a price level: `O(1)`.
-   Read/remove the oldest order: `O(1)` with a linked queue or a
    head-index queue.
-   Never use `Array.shift()` for a hot matching path because it moves
    remaining array elements and is `O(n)`.

A linked queue should provide: - `head`; - `tail`; - `size`; -
`enqueue`; - `peek`; - `dequeue`.

If cancellation is later added, a queue node can retain links so a known
order can be removed in `O(1)`. Cancellation is not required now.

### HashMap

The map avoids searching the heap for an existing price level.

-   Find price level: expected `O(1)`.
-   Reuse an existing price level: expected `O(1)`.
-   Create a new level: expected `O(1)` map operation plus `O(log P)`
    heap insertion.
-   Remove map entry when its level becomes empty.

Use a canonical `PriceKey` representation. Do not use floating-point
numbers as map keys for financial prices.

## 5.3 Price and quantity representation

Never use JavaScript `number` floating-point arithmetic for money or
asset quantities.

Use one of these approaches, selected and documented in Phase 1:

-   **Recommended:** represent price and quantity as scaled integers
    (`bigint`) using fixed market precision.
-   Alternative: use a decimal library and consistently use its decimal
    type.

For this challenge, scaled integer `bigint` values are a good fit for
matching correctness. Define how API decimal strings map to internal
units. Example: a market may define price scale and quantity scale; the
exact scale must be configured per market or explicitly fixed for the
demo.

Rules: - HTTP and Kafka payloads should represent financial values as
decimal strings. - Prisma/PostgreSQL persistence should use `Decimal` /
PostgreSQL `NUMERIC`, not floating-point columns. - Convert values at
system boundaries. - Validate precision and reject excess fractional
digits instead of silently rounding. - Do not serialize JavaScript
`bigint` directly with `JSON.stringify`; convert it to a string.

## 5.4 Matching rules

For an incoming buy order:

1.  Inspect the best ask (lowest sell price).
2.  If no ask exists, or best ask price is greater than incoming buy
    limit price, stop matching.
3.  Otherwise match against the oldest order at that best ask.
4.  Execute
    `min(incoming.remainingQuantity, resting.remainingQuantity)`.
5.  Decrease both remaining quantities.
6.  Create a trade at the resting order's price.
7.  If the resting order is fully filled, remove it from the FIFO queue.
8.  If the price level becomes empty, remove it from the map and heap.
9.  Continue until the incoming order is fully filled or no crossing
    price remains.
10. If incoming quantity remains, add it to the buy side at its limit
    price.

For an incoming sell order, apply the symmetric logic against the best
bid (highest buy price). A sell limit order can match while best bid
price is greater than or equal to its limit price.

### Priority rules

-   Price priority always comes before time priority.
-   Within the same price, older accepted/resting order comes first.
-   Partial execution does not change the resting order's time priority;
    its remaining quantity stays at the head.
-   A newly submitted order that crosses multiple price levels consumes
    the best price level first, then the next best price level.

## 5.5 Complexity

Let: - `P` = distinct active price levels on the relevant side. - `M` =
number of resting orders touched by the incoming order. - `K` = number
of price levels that become empty and must be removed.

  -----------------------------------------------------------------------
  Operation                                           Expected complexity
  ------------------------------ ----------------------------------------
  Peek best price level                                            `O(1)`

  Find an existing price level                            `O(1)` expected
  in map                         

  Append order to existing FIFO                                    `O(1)`
  queue                          

  Remove queue head                                                `O(1)`

  Insert a new price level                                     `O(log P)`

  Remove an empty price level                                  `O(log P)`

  Match one resting order            `O(1)` excluding heap-level removals

  Match an incoming order                                `O(M + K log P)`

  Rebuild the book from `N`       `O(N log P)` using normal insertion, or
  active orders                   optimize only if profiling justifies it
  -----------------------------------------------------------------------

Explain that the matching loop can touch multiple orders and price
levels. Do not claim that a whole incoming order is always `O(log P)`.

## 5.6 Order-book invariants

Test and preserve these invariants:

1.  Every resting order belongs to exactly one market, one side, and one
    price level.
2.  The price stored in a queue equals its containing price level's
    price.
3.  FIFO order is preserved within each price level.
4.  The buy heap root is the maximum bid.
5.  The sell heap root is the minimum ask.
6.  No empty price level remains in the heap or map.
7.  Remaining quantity is never negative.
8.  Filled orders have zero remaining quantity.
9.  Open orders have positive remaining quantity.
10. A trade's quantity is positive and does not exceed either matched
    order's remaining quantity before execution.
11. The sum of executed quantity for an order never exceeds its original
    quantity.

------------------------------------------------------------------------

# 6. Matching consistency and concurrency

An in-memory order book is fast, but it is not durable. PostgreSQL is
the source of truth.

## 6.1 Initial deployment constraint

For the challenge implementation, use a **single active matching owner
per market**. Do not run multiple API replicas that independently mutate
separate in-memory books for the same market.

The simplest valid challenge setup is one API process. The design must
explain how this would evolve if the application had multiple replicas.

## 6.2 Matching operation sequence

Avoid mutating the in-memory order book before the database transaction
is known to have succeeded.

Recommended flow:

1.  Acquire the matching lock for the market.
2.  Validate the incoming order.
3.  Calculate a deterministic matching plan against the current
    in-memory book without permanently mutating it.
4.  Begin a PostgreSQL transaction using Prisma interactive transaction
    support.
5.  Persist:
    -   incoming order;
    -   changed remaining quantities/statuses of resting orders;
    -   generated trades;
    -   `ORDER_ACCEPTED` outbox event.
6.  Commit the transaction.
7.  Apply the already-calculated matching plan to the in-memory book.
8.  Release the market lock.
9.  Return the accepted order response.

If the database transaction fails, do not apply the plan to memory.

If the process crashes after database commit but before applying the
plan to memory, the process restarts and reconstructs the order book
from active orders in PostgreSQL.

## 6.3 Locking options

For the initial single API process: - a process-local per-market mutex
is sufficient to serialize matching requests within that process; - do
not imply that this mutex coordinates multiple processes.

For future multi-replica deployment, document one of: - PostgreSQL
advisory locks keyed by market; - a durable market ownership/partition
strategy; - a single matching worker per market partition.

Do not implement distributed locking unless required for the challenge.
Be explicit about the single-owner assumption.

## 6.4 Recovery and rebuild

On API startup: 1. Query active orders (`OPEN`, `PARTIALLY_FILLED`) from
PostgreSQL. 2. Group them by market and side. 3. Insert them into the
order book in original priority order. 4. Ensure FIFO is restored using
a durable sequence such as `createdAt` plus a unique tie-breaker, or an
explicit per-market sequence number. 5. Mark the API ready only after
the initial rebuild completes.

A plain timestamp may not be a sufficiently robust FIFO tie-breaker when
multiple orders have equal timestamps. Prefer a monotonic per-market
sequence allocated while holding the market lock, or use
`(createdAt, id)` as a deterministic fallback for this challenge and
document the limitation.

------------------------------------------------------------------------

# 7. PostgreSQL and Prisma database design

Prisma is the ORM and migration workflow. Keep the relational model
explicit and use database constraints for invariants that can be
enforced safely.

## 7.1 Core tables

Required tables:

1.  `orders`
2.  `trades`
3.  `outbox_events`
4.  `processed_events` (or an equivalent durable idempotency table)

Optional: - `markets` if market precision/configuration is stored in the
database. - `consumer_failures` only if a separate retry/DLQ audit table
is justified.

## 7.2 `orders`

Suggested fields:

  Field                 Type              Notes
  --------------------- ----------------- ----------------------------------------
  `id`                  UUID              Primary key
  `market`              VARCHAR           Example `BTC-USD`; indexed
  `side`                enum/string       `BUY` or `SELL`
  `type`                enum/string       `LIMIT`
  `price`               DECIMAL/NUMERIC   Positive limit price
  `quantity`            DECIMAL/NUMERIC   Original quantity
  `remainingQuantity`   DECIMAL/NUMERIC   Cannot be negative
  `status`              enum/string       `OPEN`, `PARTIALLY_FILLED`, `FILLED`
  `sequence`            BIGINT            Optional deterministic market priority
  `createdAt`           TIMESTAMP         Creation time
  `updatedAt`           TIMESTAMP         Last update

Recommended constraints/indexes: - primary key on `id`; - index on
`(market, side, status, price)`; - index on `(market, createdAt, id)` or
`(market, sequence)` for deterministic rebuild; - check `price > 0`; -
check `quantity > 0`; - check `remainingQuantity >= 0`; - check
`remainingQuantity <= quantity`.

Status/quantity consistency should be enforced in application logic and
tested. If database check constraints are added through custom SQL
migrations, ensure they match the chosen statuses exactly.

### Important note on Prisma enums

Use Prisma enums for stable values such as `OrderSide`, `OrderType`, and
`OrderStatus`. Keep migrations committed. Do not edit an already-applied
migration; create a new migration.

## 7.3 `trades`

Suggested fields:

  Field           Type              Notes
  --------------- ----------------- ---------------------------
  `id`            UUID              Primary key
  `market`        VARCHAR           Market identifier
  `buyOrderId`    UUID              Foreign key to buy order
  `sellOrderId`   UUID              Foreign key to sell order
  `price`         DECIMAL/NUMERIC   Execution price
  `quantity`      DECIMAL/NUMERIC   Executed quantity
  `createdAt`     TIMESTAMP         Execution time

Indexes: - `(market, createdAt)`; - `buyOrderId`; - `sellOrderId`.

Use foreign keys with restrictive deletion behavior. Orders referenced
by trades should not be hard-deleted.

## 7.4 `outbox_events`

Suggested fields:

  Field             Type                 Notes
  ----------------- -------------------- ---------------------------------
  `id`              UUID                 Event ID; primary key
  `aggregateType`   VARCHAR              e.g. `ORDER`
  `aggregateId`     UUID                 Order ID
  `eventType`       VARCHAR              `ORDER_ACCEPTED`
  `eventVersion`    INT                  Start at `1`
  `payload`         JSONB                Versioned event body
  `occurredAt`      TIMESTAMP            Event creation time
  `publishedAt`     TIMESTAMP nullable   Set after Kafka acknowledgement
  `attempts`        INT                  Publication attempts
  `nextAttemptAt`   TIMESTAMP nullable   Optional retry schedule
  `lockedAt`        TIMESTAMP nullable   Claim lease timestamp
  `lockedBy`        VARCHAR nullable     Worker identifier
  `lastError`       TEXT nullable        Last publication error

Indexes: - partial index for unpublished events,
e.g. `publishedAt IS NULL`; - index on `nextAttemptAt` if scheduled
retry is used; - index on `(aggregateType, aggregateId, occurredAt)` for
diagnostics.

Use JSONB for the event payload, but define and validate a TypeScript
event schema. Do not treat arbitrary JSON as trusted typed data.

## 7.5 `processed_events`

Suggested fields:

  Field                 Type               Notes
  --------------------- ------------------ ---------------------------------------------
  `eventId`             UUID/VARCHAR       Primary key or unique key
  `eventType`           VARCHAR            Event type
  `status`              enum/string        `SUCCEEDED` (and optionally `FAILED_FINAL`)
  `processedAt`         TIMESTAMP          Durable completion time
  `externalReference`   VARCHAR nullable   Mock API response reference
  `lastError`           TEXT nullable      Optional diagnostic

The unique constraint on `eventId` is essential for duplicate detection.

Do not insert a success record before the external API has succeeded. If
the consumer crashes after the external API succeeds but before the
success record is committed, it will retry. The external API mock must
therefore accept an idempotency key based on the event ID.

## 7.6 Prisma schema guidance

The agent must create a valid `schema.prisma` and generate migrations.
The following is a starting shape, not a complete copy-paste schema;
adapt naming and precision to the selected Prisma version and PostgreSQL
setup.

``` prisma
enum OrderSide {
  BUY
  SELL
}

enum OrderType {
  LIMIT
}

enum OrderStatus {
  OPEN
  PARTIALLY_FILLED
  FILLED
}

model Order {
  id                String      @id @default(uuid()) @db.Uuid
  market            String      @db.VarChar(32)
  side              OrderSide
  type              OrderType   @default(LIMIT)
  price             Decimal     @db.Decimal(38, 18)
  quantity          Decimal     @db.Decimal(38, 18)
  remainingQuantity Decimal     @db.Decimal(38, 18)
  status            OrderStatus
  sequence          BigInt?
  createdAt         DateTime    @default(now()) @db.Timestamptz(6)
  updatedAt         DateTime    @updatedAt @db.Timestamptz(6)

  buyTrades         Trade[]     @relation("BuyOrder")
  sellTrades        Trade[]     @relation("SellOrder")

  @@index([market, side, status, price])
  @@index([market, createdAt, id])
  @@map("orders")
}

model Trade {
  id         String   @id @default(uuid()) @db.Uuid
  market     String   @db.VarChar(32)
  buyOrderId String   @db.Uuid
  sellOrderId String  @db.Uuid
  price      Decimal  @db.Decimal(38, 18)
  quantity   Decimal  @db.Decimal(38, 18)
  createdAt  DateTime @default(now()) @db.Timestamptz(6)

  buyOrder   Order    @relation("BuyOrder", fields: [buyOrderId], references: [id], onDelete: Restrict)
  sellOrder  Order    @relation("SellOrder", fields: [sellOrderId], references: [id], onDelete: Restrict)

  @@index([market, createdAt])
  @@index([buyOrderId])
  @@index([sellOrderId])
  @@map("trades")
}

model OutboxEvent {
  id            String    @id @default(uuid()) @db.Uuid
  aggregateType String    @db.VarChar(64)
  aggregateId   String    @db.Uuid
  eventType     String    @db.VarChar(128)
  eventVersion  Int       @default(1)
  payload       Json
  occurredAt    DateTime  @default(now()) @db.Timestamptz(6)
  publishedAt   DateTime? @db.Timestamptz(6)
  attempts      Int       @default(0)
  nextAttemptAt DateTime? @db.Timestamptz(6)
  lockedAt      DateTime? @db.Timestamptz(6)
  lockedBy      String?   @db.VarChar(128)
  lastError     String?

  @@index([publishedAt, nextAttemptAt, occurredAt])
  @@index([aggregateType, aggregateId, occurredAt])
  @@map("outbox_events")
}

model ProcessedEvent {
  eventId           String   @id @db.VarChar(128)
  eventType         String   @db.VarChar(128)
  status            String   @db.VarChar(32)
  processedAt       DateTime @default(now()) @db.Timestamptz(6)
  externalReference String?  @db.VarChar(256)
  lastError         String?

  @@map("processed_events")
}
```

Schema requirements: - Use `Decimal` for financial values. - Ensure
PostgreSQL `NUMERIC` precision/scale matches the supported market
precision. - Add check constraints in SQL migrations where Prisma schema
syntax does not express them. - Validate the generated migration SQL. -
Do not assume Prisma `@updatedAt` replaces all database-level
consistency rules. - Decide whether event IDs are UUIDs or strings and
use the same representation across outbox, Kafka envelope, and
processed-event records. - Use a transaction client type for repository
methods that participate in a transaction.

## 7.7 Transaction boundaries with Prisma

The order placement use case must persist all related changes
atomically:

-   incoming order;
-   resting order updates;
-   trades;
-   outbox event.

Use `prisma.$transaction(async (tx) => { ... })` (interactive
transaction) where necessary.

Rules: - Do not call Kafka inside the database transaction. - Do not
call the mock external API inside the database transaction. - Keep the
transaction short. - If any write fails, all writes in the transaction
must roll back. - Apply the in-memory matching plan only after commit
succeeds. - Avoid leaking Prisma model types into domain entities; map
persistence records to domain types in repository adapters.

## 7.8 Repository contracts

Define application-facing interfaces, for example:

-   `OrderRepository`
    -   `findById`
    -   `findActiveByMarket`
    -   `save` / transaction-aware persistence methods
-   `TradeRepository`
    -   persist trades
    -   query trades
-   `OutboxRepository`
    -   claim pending events
    -   mark published
    -   record publish failure
-   `ProcessedEventRepository`
    -   check/record successful processing idempotently

The Prisma implementation belongs in infrastructure. Use a transaction
unit-of-work or pass a narrowly typed transaction context where multiple
repositories must share one transaction. Do not expose the entire Prisma
client to domain or application code.

------------------------------------------------------------------------

# 8. Transactional Outbox and Kafka design

## 8.1 Why the Outbox is required

A direct sequence such as:

1.  save order in PostgreSQL;
2.  publish to Kafka;

has a dual-write failure window. If the process crashes after step 1 and
before step 2, the order exists but the event is lost.

The reverse order is also unsafe: Kafka may receive an event for an
order whose database transaction later fails.

Use the Transactional Outbox:

-   In the same PostgreSQL transaction, save the order/trades and an
    outbox row.
-   A separate publisher process publishes the outbox row to Kafka.
-   After Kafka acknowledges publication, mark the row as published.

This ensures an accepted order and its pending event are committed
atomically.

## 8.2 Event contract

Topic: `orders.events`

Initial event type: `ORDER_ACCEPTED`

Suggested envelope:

``` json
{
  "eventId": "uuid",
  "eventType": "ORDER_ACCEPTED",
  "eventVersion": 1,
  "occurredAt": "2026-01-01T12:00:00.000Z",
  "aggregateId": "order-uuid",
  "aggregateType": "ORDER",
  "partitionKey": "BTC-USD",
  "data": {
    "orderId": "order-uuid",
    "market": "BTC-USD",
    "side": "BUY",
    "type": "LIMIT",
    "price": "42000.00",
    "quantity": "0.10"
  }
}
```

Rules: - Validate event payloads at the consumer boundary. - Use decimal
strings for price and quantity. - Include an event ID that remains
stable across publisher retries. - Include an explicit event version for
future compatibility. - The Kafka key should be the market identifier to
group events for the same market into the same partition. - Keep the
initial event contract small; do not introduce a generic event
framework.

The assignment specifically requires publishing order events when an
order is accepted. Do not add extra event types unless they are needed
and approved.

## 8.3 Outbox publisher behavior

1.  Poll PostgreSQL for due, unpublished events.
2.  Claim a small batch safely.
3.  Use `FOR UPDATE SKIP LOCKED` in a short transaction, or an
    equivalent atomic claim/lease strategy.
4.  Commit the claim before making the Kafka network call.
5.  Publish each event with the market as Kafka key.
6.  Wait for broker acknowledgement.
7.  Mark the event as published.
8.  On failure, increment attempts, save diagnostic information, and
    schedule retry with bounded backoff.
9.  Expire/recover abandoned claims after worker crash using a lease
    timeout.

Do not hold database row locks or an open transaction while waiting for
Kafka.

Multiple publisher workers may claim different rows. However, if strict
per-market event ordering is required, the publisher must preserve the
relevant per-market sequence; Kafka keying alone only preserves the
order in which records are appended to a partition. It does not
automatically reconstruct PostgreSQL commit order if publishers race.

For the challenge, use one publisher process or serialize publication
per market and document the scaling path.

## 8.4 Kafka topic and partitioning

-   Topic: `orders.events`.
-   Use a small local partition count suitable for Docker Compose.
-   Message key: `market`.
-   Events with the same key are routed to the same partition under a
    stable partitioning configuration.
-   Kafka preserves order within a partition, not across partitions.
-   Consumer parallelism for one consumer group is bounded by the number
    of partitions.
-   Increasing partitions later can change key-to-partition mapping;
    document this as an operational consideration.

Do not create many topics for a single event type.

## 8.5 Consumer processing sequence

1.  Receive a Kafka message.
2.  Parse and validate the envelope.
3.  Check whether `eventId` has already been successfully processed.
4.  If already successful, do not call the external API again; commit
    the offset.
5.  Otherwise call the mock external API with
    `Idempotency-Key: <eventId>`.
6.  If the API succeeds, persist a `SUCCEEDED` processed-event record.
7.  Only after the durable success record exists, commit the Kafka
    offset.
8.  If the process crashes before offset commit, Kafka may redeliver;
    the idempotency record and external API idempotency key protect
    against duplicate effects.

### Critical failure window

The external API may succeed and then the consumer may crash before the
processed-event record is committed. On redelivery, the consumer must
call the external API again using the same idempotency key. The mock API
must return the same logical result rather than performing the operation
twice.

A database idempotency table alone cannot make a non-idempotent remote
API call exactly once.

## 8.6 Delivery guarantee and offset policy

Use **at-least-once** processing.

-   Disable automatic offset commits.
-   Commit offsets only after a durable outcome:
    -   successful processing has been recorded;
    -   the event was already recorded as successfully processed;
    -   or a permanent failure has been durably routed to a dead-letter
        mechanism.
-   Do not commit an offset before processing has completed.
-   Do not claim end-to-end exactly-once behavior across PostgreSQL,
    Kafka, and an external HTTP API.

The expected result is that a message may be delivered more than once,
but duplicate deliveries do not create duplicate external effects.

## 8.7 Retry and dead-letter handling

Classify failures:

-   **Transient:** timeout, connection reset, rate limit, temporary
    server error.
-   **Permanent:** invalid event schema, unsupported event version,
    invalid business data, or a non-retryable client error.

For transient errors: - retry a bounded number of times; - use
exponential backoff with jitter; - configure request timeouts; - do not
retry forever in a tight loop.

For permanent errors or exhausted retries: - publish a failure record to
a dead-letter topic (for example `orders.events.dlq`) or persist a
durable failure record; - ensure the DLQ write is acknowledged/durable
before committing the original message offset; - include original event
ID, topic, partition, offset, error classification, attempt count, and
timestamp.

For a small challenge, bounded inline retries are acceptable. Explain
that sleeping inside a Kafka message handler blocks progress on that
partition. A more scalable design would use retry topics or a durable
delayed-retry scheduler. Do not build a complex retry-topic topology
unless the reviewer approves it.

## 8.8 Consumer scaling and ordering

-   Run consumers in the same consumer group.
-   Kafka assigns each partition to at most one consumer in that group
    at a time.
-   Adding consumers increases parallelism only up to the partition
    count.
-   A single partition is processed in order by its assigned consumer,
    provided the handler does not process messages concurrently in a way
    that reorders completion.
-   Keying by market keeps the same market's events on the same
    partition.
-   Do not assume order across different markets.
-   During rebalances, stop accepting new work, finish or safely abandon
    in-flight work, and commit only completed offsets.
-   If processing multiple messages concurrently, commit offsets
    carefully; the simplest initial implementation is sequential
    processing per partition.

------------------------------------------------------------------------

# 9. HTTP API design

Keep endpoints minimal and versioned.

  ------------------------------------------------------------------------------
  Method                  Endpoint                       Purpose
  ----------------------- ------------------------------ -----------------------
  `POST`                  `/api/v1/orders`               Validate and submit a
                                                         limit order

  `GET`                   `/api/v1/orders/:id`           Retrieve one order

  `GET`                   `/api/v1/orders`               List orders with basic
                                                         pagination/filtering

  `GET`                   `/api/v1/order-book/:market`   Read current order-book
                                                         snapshot

  `GET`                   `/api/v1/trades`               List recent trades with
                                                         basic pagination
  ------------------------------------------------------------------------------

A processing-status endpoint may be added if it materially helps
demonstrate the asynchronous flow, but it is not mandatory.

### 9.1 Create-order request

Example:

``` json
{
  "market": "BTC-USD",
  "side": "BUY",
  "type": "LIMIT",
  "price": "42000.00",
  "quantity": "0.10"
}
```

Validation: - market is supported; - side is `BUY` or `SELL`; - type is
`LIMIT`; - price is positive; - quantity is positive; - decimal
precision is supported; - values are within configured bounds; - unknown
fields are rejected or handled consistently.

### 9.2 Response semantics

A successful response means: - the order and resulting trades were
committed to PostgreSQL; - the `ORDER_ACCEPTED` outbox event was
committed.

It does **not** mean: - Kafka publication has necessarily completed; -
the external API has completed processing.

Return an order ID, current order status, original quantity, remaining
quantity, and creation time. Use appropriate HTTP status codes and a
consistent error shape.

### 9.3 HTTP idempotency

Consider supporting an `Idempotency-Key` header on `POST /orders` to
protect against client retries creating duplicate orders. This is
separate from Kafka event idempotency.

It is optional for the assignment. If implemented, persist the key with
a uniqueness constraint and define how a repeated key with a different
request body is handled. Do not confuse request idempotency with
consumer idempotency.

------------------------------------------------------------------------

# 10. Mock external API

Provide a small local HTTP service or an in-process mock adapter that
simulates the external exchange/partner API.

Requirements: - accept an order event or a compact order payload; -
accept an idempotency key; - return a stable result for repeated
idempotency keys; - allow deterministic simulation of transient and
permanent failures for tests; - expose enough logging to verify calls
and deduplication.

Do not connect to a real exchange.

The mock must support test scenarios such as: - normal success; -
timeout or temporary server error; - permanent client error; - same
idempotency key called twice returns the same logical result.

------------------------------------------------------------------------

# 11. Reliability, process lifecycle, and Kubernetes readiness

Kubernetes manifests are not required. Implement sensible process
behavior and document deployment considerations.

## 11.1 Graceful shutdown

For all three processes: - handle `SIGTERM` and `SIGINT`; - stop
accepting new HTTP requests or new Kafka work; - finish in-flight
operations within a configurable timeout; - close Kafka
producer/consumer connections; - disconnect Prisma cleanly; - release
resources and timers; - exit with a meaningful status.

For the consumer, do not commit offsets for unfinished work.

For the outbox worker, ensure claimed events are recoverable if the
process exits before publication/marking is complete.

## 11.2 Health checks

Provide or document: - **Liveness:** process is alive and not
irrecoverably stuck. - **Readiness:** required dependencies are
available and startup recovery (including order-book rebuild) has
completed. - **Dependency health:** PostgreSQL and Kafka connectivity
can be checked separately.

Do not make liveness fail merely because Kafka is temporarily
unavailable; that can create restart loops. Readiness may reflect
inability to serve operations that depend on the unavailable component.

## 11.3 Reliability practices

-   Structured logs with correlation/request ID and event ID.
-   Avoid logging secrets or full sensitive payloads.
-   Configurable timeouts and retry limits.
-   Bounded worker batches.
-   Connection cleanup.
-   Database migrations on startup/deployment as a controlled step, not
    concurrently from every replica.
-   Metrics or at least observable counters for outbox backlog, publish
    failures, consumer lag, retries, and processing failures.
-   Validate all external input, including Kafka payloads.
-   Use environment variables and `.env.example`; never commit secrets.

------------------------------------------------------------------------

# 12. Docker Compose and local development

Provide a `docker-compose.yml` for the local dependencies and
application processes.

Required local infrastructure: - PostgreSQL; - Kafka and its required
local dependencies (for example, KRaft configuration or the selected
Kafka distribution); - mock external API if it is a separate service.

The application may be run directly on the host or in Compose, but
README instructions must be deterministic and tested.

The README must explain: 1. prerequisites; 2. environment configuration;
3. starting dependencies; 4. installing dependencies; 5. running Prisma
migrations; 6. generating Prisma Client; 7. starting API; 8. starting
outbox worker; 9. starting consumer; 10. running tests; 11. example
order submission; 12. how to inspect Kafka/outbox/consumer behavior; 13.
how to stop and reset the local environment.

Use health checks and dependency readiness in Compose where supported.
Do not assume that container start order means a dependency is ready.

------------------------------------------------------------------------

# 13. Testing strategy

Automated tests are required. Prioritize meaningful behavior and failure
cases over a large number of shallow tests.

## 13.1 Unit tests --- domain and matching

Test at least:

### Validation and order rules

-   valid buy order;
-   valid sell order;
-   zero/negative price rejected;
-   zero/negative quantity rejected;
-   unsupported side/type rejected;
-   unsupported decimal precision rejected.

### Price and time priority

-   best ask selected for a buy;
-   best bid selected for a sell;
-   better price level has priority;
-   FIFO at identical price;
-   older order at same price is matched first.

### Partial and multiple execution

-   incoming order partially fills one resting order;
-   incoming order fully fills one resting order;
-   one incoming order matches multiple resting orders;
-   one incoming order consumes multiple price levels;
-   incoming order partially fills and rests with remaining quantity;
-   incoming order fully fills and does not rest;
-   resting order partially fills and retains FIFO priority.

### Non-crossing behavior

-   buy limit below best ask does not match;
-   sell limit above best bid does not match;
-   non-crossing incoming order is added to its side.

### Invariants and edge cases

-   no negative remaining quantity;
-   no empty price level remains;
-   heap root remains correct after insertion/removal;
-   map and heap remain consistent;
-   equal timestamps use deterministic FIFO tie-breaker;
-   decimal precision does not introduce floating-point errors.

## 13.2 Unit tests --- heap and queue

Test binary heap: - insertion; - peek; - pop; - ordering for min-heap
and max-heap; - empty behavior; - repeated values; - heap property after
many operations.

Test FIFO queue: - enqueue/dequeue; - peek; - empty behavior; -
head/tail consistency; - large number of operations without array
shifting.

## 13.3 Integration tests --- PostgreSQL and Prisma

Use a real PostgreSQL test database (for example, a disposable
container).

Test: - Prisma migrations apply cleanly; - order creation; - trade
persistence and relations; - order updates; - transaction rollback when
one write fails; - order/trades/outbox committed atomically; - unique
processed-event constraint; - outbox claim concurrency does not give the
same active lease to two workers; - expired leases can be recovered.

## 13.4 Integration tests --- Kafka and outbox

Test: - outbox row is published to Kafka; - published timestamp is set
only after broker acknowledgement; - publish failure leaves event
pending/retryable; - publisher crash after Kafka acknowledgement but
before DB mark can cause duplicate publication; - duplicate publication
is safe for consumer; - market key is used as Kafka message key; - event
schema/version validation.

## 13.5 Consumer tests

Test: - successful API call records processed event and commits
offset; - duplicate event does not create a second external effect; -
API timeout is retried; - transient failure eventually succeeds; -
permanent failure is routed to DLQ/durable failure path; - offset is not
committed before durable processing outcome; - consumer
restart/redelivery is safe; - external API success followed by consumer
crash is safe because the same idempotency key is reused; - graceful
shutdown does not commit unfinished work.

## 13.6 End-to-end test

Demonstrate this complete flow:

1.  Submit an order through HTTP.
2.  Verify order is persisted.
3.  Verify outbox event is persisted in the same transaction.
4.  Run publisher and verify Kafka receives the event.
5.  Run consumer and verify mock API is called.
6.  Verify processed-event record exists.
7.  Verify order/trade state is correct.

Also demonstrate at least one duplicate/failure recovery scenario.

------------------------------------------------------------------------

# 14. Documentation and code-quality requirements

## 14.1 README

Must contain: - project purpose and scope; - architecture summary; -
prerequisites; - environment variables; - local startup instructions; -
migration and Prisma generation commands; - run commands for each
process; - test commands; - example HTTP requests; - explanation of
expected asynchronous behavior; - troubleshooting notes.

## 14.2 Architecture document

Create `ARCHITECTURE.md` with: - architecture diagram; - module
boundaries; - order lifecycle; - matching algorithm explanation; - data
structures and complexity table; - database ERD or table relationship
summary; - transaction boundaries; - transactional outbox flow; - Kafka
event schema; - partitioning and ordering; - consumer idempotency and
offset policy; - retry/DLQ behavior; - failure scenarios and recovery; -
scaling and Kubernetes-readiness considerations; - key assumptions and
trade-offs.

## 14.3 Code quality

-   Enable strict TypeScript settings.
-   Keep domain code framework-independent.
-   Use dependency inversion and constructor injection where
    appropriate.
-   Keep functions focused and names explicit.
-   Avoid `any`; validate untrusted input and narrow types.
-   Avoid broad catch blocks that hide failures.
-   Use typed domain/application errors and map them to HTTP errors at
    the boundary.
-   Keep Prisma types in persistence adapters.
-   Keep Kafka client types in Kafka adapters.
-   Use structured logging.
-   Keep configuration centralized and validated at startup.
-   Use consistent formatting and lint rules.
-   Do not create abstractions solely for hypothetical future
    requirements.
-   Avoid overengineering and unnecessary dependencies.

------------------------------------------------------------------------

# 15. Implementation phases

Each phase is intentionally small. The coding agent must stop after each
phase and wait for reviewer approval.

## Phase 0 --- Repository inspection and technical foundation

**Goal:** Establish a clean, reproducible TypeScript project before
implementing business logic.

**Implementation status:** Completed on 2026-11-26. Acceptance checks
passed; awaiting reviewer approval before Phase 1.

**Tasks** 1. Inspect the existing repository before changing anything.
2. Identify the current package manager and existing framework, if any.
3. Preserve useful existing conventions; do not replace the stack
without reason. 4. Configure strict TypeScript. 5. Configure formatter
and linter. 6. Configure unit-test runner. 7. Add environment
configuration validation. 8. Add basic application logging. 9. Create
the initial Clean Architecture folder structure. 10. Add scripts for
format, lint, type-check, and tests.

**Deliverables** - Working project skeleton. - `tsconfig` with strict
mode. - Lint/format/test configuration. - `.env.example`. - Short README
with setup commands.

**Acceptance criteria**

- [x] Clean install works (`pnpm install --frozen-lockfile --offline`).
- [x] Type-check passes (`pnpm typecheck`).
- [x] Lint passes (`pnpm lint`).
- [x] Test runner executes tests (`pnpm test`: 2 files, 3 tests passed).
- [x] No order-domain business logic has been introduced in this phase.

**Stop for review.**

## Phase 1 --- Domain primitives and financial value representation

**Goal:** Define safe, framework-independent domain types.

**Implementation status:** Completed on 2026-11-26. Acceptance checks
passed; awaiting reviewer approval before Phase 2.

**Tasks** 1. Define `OrderSide`, `OrderType`, and `OrderStatus`. 2.
Define market identifier rules. 3. Define price and quantity
representation. 4. Implement parsing/validation for decimal strings. 5.
Ensure no financial arithmetic uses JS floating-point `number`. 6.
Define Order and Trade domain entities or strongly typed domain models.
7. Define domain errors. 8. Define order invariants and status
transitions. 9. Write unit tests for precision, positivity, and status
rules.

**Deliverables** - Domain types and value objects. - Financial precision
policy documented. - Unit tests.

**Acceptance criteria**

- [x] Invalid decimal values are rejected, including excess precision.
- [x] Eight-place fixed precision is represented and compared with `bigint`.
- [x] Price, quantity, and market values serialize as strings.
- [x] Domain module has no framework, Prisma, or Kafka imports.
- [x] Tests cover market syntax, numeric precision, positivity, order
  invariants, and status transitions.
- [x] Type-check, lint, and all tests pass (`pnpm test`: 6 files, 25 tests).

**Stop for review.**

## Phase 2 --- Heap and FIFO queue data structures

**Goal:** Implement and verify the data structures required by the order
book.

**Implementation status:** Completed on 2026-11-26. Acceptance checks
passed; awaiting reviewer approval before Phase 3.

**Tasks** 1. Implement generic binary heap with comparator. 2. Support
min-heap and max-heap configurations. 3. Implement FIFO queue without
`Array.shift()`. 4. Implement `PriceLevel`. 5. Implement a price-side
structure containing heap and `Map<PriceKey, PriceLevel>`. 6. Ensure
empty levels are removed from both heap and map. 7. Add invariant checks
in tests or development-only assertions.

**Deliverables** - Heap, queue, price-level, and price-side
implementations. - Thorough unit tests. - Complexity notes.

**Acceptance criteria**

- [x] Min-heap and max-heap ordering holds after insertions and arbitrary
  removals.
- [x] Linked FIFO queue preserves order with O(1) enqueue, peek, and
  dequeue operations; it does not use `Array.shift()`.
- [x] Price levels enforce normalized price consistency and preserve FIFO.
- [x] Price-side heap and map remain consistent as levels are added and
  pruned; best bid and ask priorities are correct.
- [x] Heap level insertion/removal is O(log P) when removing the best
  level. General arbitrary heap removal performs O(P) lookup plus O(log P)
  repair, as documented.
- [x] No additional data-structure dependency was introduced.
- [x] Type-check and lint pass; all tests pass (`pnpm test`: 10 files,
  34 tests).

**Stop for review.**

## Phase 3 --- Order book and matching engine

**Goal:** Implement the complete in-memory matching behavior without
persistence or HTTP.

**Implementation status:** Completed on 2026-11-26. Acceptance checks
passed; awaiting reviewer approval before Phase 4.

**Tasks** 1. Implement one order book per market. 2. Add buy max-heap
and sell min-heap. 3. Implement crossing-price checks. 4. Implement
price priority and FIFO. 5. Implement partial fills. 6. Implement
multiple matches for one incoming order. 7. Implement trade generation
at the documented resting-order price assumption. 8. Return a matching
result/plan that describes: - updated incoming order; - changed resting
orders; - generated trades; - whether the incoming order rests. 9.
Prefer a deterministic plan/apply model so the caller can persist first
and mutate live memory only after commit. 10. Add tests for all matching
cases and invariants. 11. Document complexity.

**Deliverables** - `MatchingEngine`. - `OrderBook`. - Matching
result/plan types. - Unit tests and complexity notes.

**Acceptance criteria**

- [x] Price priority, FIFO, and partial execution work for buys and sells.
- [x] One incoming order can match multiple resting orders and price
  levels, and trades use the resting order's price.
- [x] Remaining quantities stay non-negative and fills do not exceed
  either order's remainder.
- [x] Matching returns the updated incoming order, resting-order changes,
  trades, and whether the incoming order rests.
- [x] Planning does not mutate the book; applying a stale or foreign plan
  is rejected before mutation.
- [x] Matching complexity and data-structure behavior are documented and
  covered by tests.
- [x] Matching code has no database, HTTP, or Kafka dependency.
- [x] Type-check and lint pass; all tests pass (`pnpm test`: 11 files,
  43 tests).

**Stop for review.**

## Phase 4 --- Prisma schema and PostgreSQL persistence

**Goal:** Create the durable data model using Prisma.

**Implementation status:** Completed on 2026-11-26. The user verified the
Prisma migration and PostgreSQL-backed persistence behavior; ready for
review before Phase 5.

**Tasks** 1. Add PostgreSQL to local development configuration. 2.
Configure Prisma and `DATABASE_URL`. 3. Create enums and models for: -
Order; - Trade; - OutboxEvent; - ProcessedEvent. 4. Use `Decimal` fields
mapped to PostgreSQL `NUMERIC`. 5. Add relations, indexes, unique
constraints, and appropriate delete behavior. 6. Add SQL check
constraints through migrations where needed. 7. Generate and review
migration SQL. 8. Generate Prisma Client. 9. Implement persistence
mappers so Prisma models do not leak into the domain. 10. Implement
repository interfaces and Prisma adapters. 11. Add integration tests
using PostgreSQL.

**Deliverables** - `schema.prisma`. - Initial migration(s). - Prisma
client setup. - Repository adapters. - Persistence integration tests.

**Acceptance criteria**

- [x] Migration applies to a clean PostgreSQL database (verified by user).
- [x] Decimal values round-trip through Prisma mappers and PostgreSQL
  without precision loss.
- [x] Relations, indexes, and SQL check constraints match the design.
- [x] Duplicate processed event IDs are rejected by the database primary
  key.
- [x] Prisma-specific types stay inside infrastructure.
- [x] PostgreSQL integration tests prove transaction rollback behavior.
- [x] Prisma validation/client generation, type-check, lint, and unit tests
  pass (`pnpm test`: 13 files, 45 tests).

**Stop for review.**

## Phase 5 --- Transaction boundary and matching persistence

**Implementation status:** Implemented on 2026-11-26. Type-check, lint,
and all unit tests pass. PostgreSQL integration tests now cover transactional
rollback and startup recovery, but were skipped in this environment because
`TEST_DATABASE_URL` is not set. Run them against the configured test database
before marking Phase 5 complete or starting Phase 6.

**Goal:** Persist order placement and matching results atomically.

**Tasks** 1. Define `PlaceOrder` command and use case. 2. Define
repository/unit-of-work contracts needed for a shared transaction. 3.
Add per-market matching serialization for the single API process. 4.
Calculate matching plan without mutating the live order book. 5. Persist
incoming order, resting-order updates, and trades in one Prisma
transaction. 6. Persist the `ORDER_ACCEPTED` outbox row in that same
transaction. 7. Commit. 8. Apply matching plan to the in-memory order
book only after successful commit. 9. Handle transaction failures
without changing memory. 10. Add startup order-book rebuild from active
database orders. 11. Add integration tests for rollback and restart
recovery.

**Deliverables** - `PlaceOrderUseCase`. - Transaction-aware
repositories/unit of work. - Market mutex/lock abstraction for the
single process. - Order-book rebuild service. - Integration tests.

**Acceptance criteria**

- [x] Order, trade, and outbox writes share one Prisma transaction.
- [x] Failed persistence leaves the in-memory book unchanged.
- [x] Active orders rebuild in deterministic `(createdAt, id)` FIFO order.
- [x] Same-market requests serialize within the single process.
- [x] Lock behavior is documented as process-local; no distributed lock is claimed.
- [x] Type-check, lint, and unit tests pass (`pnpm test`: 16 files, 51 tests).
- [ ] PostgreSQL integration tests pass against `TEST_DATABASE_URL` (not run: variable unavailable).

**Stop for review.**

## Phase 6 --- HTTP API and request validation

**Implementation status:** Implemented on 2026-11-26. Type-check, lint,
unit tests, and build pass. HTTP integration coverage is added, but the
test process could not bind a loopback socket in this environment (`listen
EPERM`); it is opt-in with `RUN_HTTP_API_TESTS=1`. PostgreSQL-dependent
integration tests also require their configured test database. Run both
integration suites in an environment with loopback access and `TEST_DATABASE_URL`
before marking Phase 6 complete.

**Goal:** Expose the order workflow through a small, well-validated API.

**Tasks** 1. Select or use the existing HTTP framework. 2. Implement
`POST /api/v1/orders`. 3. Implement `GET /api/v1/orders/:id`. 4.
Implement basic paginated `GET /api/v1/orders`. 5. Implement
`GET /api/v1/order-book/:market`. 6. Implement `GET /api/v1/trades`. 7.
Add request DTO validation and response mapping. 8. Add consistent error
responses. 9. Ensure successful POST semantics are documented: database
commit + outbox commit, not external completion. 10. Add API integration
tests.

**Deliverables** - HTTP controllers/routes. - DTOs and validation. - API
integration tests. - Updated README with API examples.

**Acceptance criteria**

- [x] DTO validation rejects malformed values and unknown fields.
- [x] Orders, order-book levels, and trades have HTTP read routes with pagination where applicable.
- [x] Errors use a consistent structured response, including domain validation and missing orders.
- [x] Successful order response documents database plus outbox commit semantics.
- [x] HTTP layer has no Kafka publisher or external API dependency.
- [x] Type-check, lint, unit tests, and build pass.
- [ ] HTTP integration tests pass with loopback access (`RUN_HTTP_API_TESTS=1`; not run because this environment returns `listen EPERM`).
- [ ] PostgreSQL-backed API behavior is exercised against `TEST_DATABASE_URL` (not run: variable unavailable).

**Stop for review.**

## Phase 7 --- Transactional Outbox publisher

**Implementation status:** Implemented on 2026-11-26. Type-check, lint,
build, and unit tests pass. PostgreSQL claim/lease integration coverage is
added, but integration tests were skipped because `TEST_DATABASE_URL` is
not set; no Kafka broker was available for broker-level verification. Run
the integration suite against PostgreSQL and Kafka before marking this
phase complete.

**Goal:** Reliably publish committed order events to Kafka.

**Tasks** 1. Add Kafka to Docker Compose. 2. Define Kafka topic
configuration and event schema. 3. Implement outbox polling and
claiming. 4. Use `SKIP LOCKED` or an equivalent safe claim strategy. 5.
Use leases so abandoned claims can be recovered. 6. Publish with stable
event ID and market key. 7. Mark published only after Kafka
acknowledgement. 8. Implement bounded retry/backoff and failure
recording. 9. Implement the outbox worker bootstrap process. 10. Add
tests for publication success, failure, and duplicate-publication
window.

**Deliverables** - Kafka producer adapter. - Outbox publisher use
case/worker. - Event contract and validation. - Docker Compose Kafka
configuration. - Integration tests.

**Acceptance criteria**

- [x] Order and outbox event remain atomically committed by the Phase 5 unit of work.
- [x] A polling worker claims rows with typed Prisma queries in a serializable transaction, retrying serialization conflicts, and uses expiring leases.
- [x] Kafka publication uses the stable event ID and market key.
- [x] Failed publish is recorded with bounded exponential retry; it is not marked published.
- [x] Publication occurs after the claim transaction closes.
- [x] Duplicate publication after the broker-ack/database-ack crash window retains the same event ID.
- [x] Same-market ordering limitations are documented.
- [x] Type-check, lint, unit tests, and build pass (`pnpm test`: 17 files, 56 tests).
- [ ] PostgreSQL claim/lease integration tests pass against `TEST_DATABASE_URL` (not run: variable unavailable).
- [ ] Kafka broker-level delivery is verified (not run: broker unavailable in this environment).

**Stop for review.**

## Phase 8 --- Mock external API

**Implementation status:** Implemented on 2026-11-26 as the standalone
`mock-api` Nest project beside `order-service`. It has its own package,
lockfile, environment config, and run scripts, and does not require
PostgreSQL or Kafka. Its type-check, lint, build, and tests pass.

**Goal:** Provide a deterministic external dependency for consumer
integration.

**Tasks** 1. Implement a small HTTP mock service or adapter. 2. Require
an idempotency key. 3. Store/recognize previously processed keys. 4.
Return stable results for duplicate keys. 5. Add configurable failure
modes for tests. 6. Add tests for success, duplicate key, transient
failure, and permanent failure.

**Deliverables** - Mock API implementation. - API contract. - Tests. -
Local run configuration.

**Acceptance criteria**

- [x] Repeating an idempotency key with the same payload returns the stored result without repeating the logical effect.
- [x] Reusing a key with a different payload returns `409 Conflict`.
- [x] Transient failure mode returns a configurable number of `503` responses before succeeding on retry.
- [x] Permanent failure mode consistently returns `422`.
- [x] Tests cover success, duplicate keys, transient failures, and permanent failures.
- [x] No real external exchange integration exists; the mock stores idempotency state in memory.
- [x] Standalone project type-check, lint, build, and unit tests pass (`mock-api`: 2 files, 7 tests).

**Stop for review.**

## Phase 9 --- Kafka consumer and idempotent processing

**Implementation status:** Implemented on 2026-11-26 as a separate
`consumer.main.ts` Nest process. Type-check, lint, build, and unit tests
pass. PostgreSQL migration/integration and Kafka broker integration
remain to be run in an environment with the configured test database and
broker.

**Goal:** Process order events safely with at-least-once delivery.

**Tasks** 1. Implement Kafka consumer bootstrap. 2. Join a named
consumer group. 3. Disable auto-commit. 4. Validate event envelopes and
versions. 5. Check `ProcessedEvent` by event ID. 6. Call mock API with
the event ID as idempotency key. 7. Persist successful processing. 8.
Commit offsets only after durable success or durable terminal failure
routing. 9. Implement transient retry with bounded exponential backoff
and jitter. 10. Implement permanent failure/DLQ handling. 11. Ensure DLQ
acknowledgement happens before original offset commit. 12. Handle
consumer shutdown and rebalances safely. 13. Add integration tests for
duplicates, retries, failures, and crash windows.

**Deliverables** - Kafka consumer adapter and bootstrap. -
`ProcessOrderEventUseCase`. - Idempotency persistence. - Retry/DLQ
policy. - Consumer integration tests.

**Acceptance criteria**

- [x] Duplicate processed events skip the mock API call; the event ID is the mock API idempotency key.
- [x] Offsets are manually committed only after a success record or acknowledged DLQ plus terminal failure record.
- [x] Transient failures use bounded exponential backoff with jitter and leave the Kafka offset uncommitted after exhaustion.
- [x] Permanent event/external failures route to the DLQ; repeated failures use a stable DLQ key and idempotent failure record.
- [x] Kafka consumer uses a named group, `autoCommit: false`, and one message at a time to preserve partition order.
- [x] Delivery is documented as at least once; no end-to-end exactly-once claim is made.
- [x] Type-check, lint, build, and unit tests pass (`pnpm test`: 19 files, 66 tests).
- [ ] PostgreSQL migration and integration tests pass against `TEST_DATABASE_URL` (not run: variable unavailable).
- [ ] Kafka broker redelivery and DLQ acknowledgement behavior are integration-tested (not run: broker unavailable).

**Stop for review.**

## Phase 10 --- Process lifecycle, health, and observability

**Goal:** Make all three processes robust and deployment-ready.

**Status: Implemented locally; broker/database failure verification remains pending.**

**Tasks** 1. Add graceful shutdown to API, outbox worker, and consumer. ✓
2. Add liveness/readiness endpoints. ✓ 3. Ensure API readiness waits for
order-book rebuild. ✓ 4. Ensure consumer stops polling and leaves unfinished
offsets uncommitted after its bounded drain period. ✓ 5. Claimed outbox rows
remain recoverable through lease expiry. ✓ 6. Add structured event logs with
event IDs for outbox and consumer processing. ✓ 7. Add counters/gauges for
outbox backlog/publication failures and consumer outcomes/retries/failures,
including consumer lag polling. ✓ 8. Add configurable HTTP request
timeout and shutdown grace period. ✓ 9. Document Kubernetes probes and
termination grace considerations. ✓

**Deliverables** - Lifecycle handling. - Health checks. - Logging and
basic metrics. - Deployment notes.

**Acceptance criteria** - SIGTERM triggers graceful shutdown. -
Unfinished Kafka messages are not incorrectly committed. - Claimed
outbox rows are recoverable. - Health checks distinguish liveness from
readiness. - Logs make a failed order/event traceable.

**Stop for review.**

Verification: typecheck, lint, unit tests, and build are the local checks for
this phase. Kafka/PostgreSQL shutdown and lease recovery checks require the
configured integration services and remain to be verified.

## Phase 11 --- End-to-end tests and failure scenarios

**Goal:** Prove the full order-to-external-API flow.

**Tasks** 1. Start PostgreSQL and Kafka in test infrastructure. 2.
Submit an order through HTTP. 3. Verify order/trades/outbox transaction.
4. Publish event through outbox worker. 5. Consume event. 6. Verify mock
API effect. 7. Verify processed-event record and offset behavior. 8.
Test duplicate event delivery. 9. Test external API timeout and
recovery. 10. Test publisher crash window. 11. Test consumer crash after
external API success. 12. Test database transaction rollback. 13. Test
API restart and order-book rebuild.

**Deliverables** - End-to-end test suite. - Test scripts/fixtures. -
Failure scenario documentation.

**Acceptance criteria** - Complete flow works locally. - Critical crash
and duplicate scenarios are covered. - Tests are repeatable and do not
rely on arbitrary sleeps where deterministic synchronization is
possible.

**Stop for review.**

## Phase 12 --- Final documentation and delivery review

**Goal:** Make the project easy to run, understand, and evaluate.

**Tasks** 1. Complete README. 2. Complete `ARCHITECTURE.md`. 3. Include
matching complexity table. 4. Include database design and relationships.
5. Include event envelope and Kafka key/partition explanation. 6.
Explain outbox and idempotency failure windows. 7. Explain offset policy
and at-least-once guarantee. 8. Explain consumer scaling and ordering.
9. Explain graceful shutdown, health checks, and Kubernetes
considerations. 10. Verify Docker Compose startup from a clean
environment. 11. Run formatting, lint, type-check, unit, integration,
and E2E tests. 12. Remove dead code, debug statements, unused
dependencies, and secrets. 13. Review the implementation against every
requirement in Section 2.

**Deliverables** - Complete source code. - README. -
`ARCHITECTURE.md`. - Automated tests. - Docker Compose local
environment.

**Acceptance criteria** - All assignment requirements are addressed. - A
reviewer can run the project using README instructions. - All quality
checks pass. - Design assumptions and limitations are clearly stated. -
No unnecessary product or infrastructure scope has been added.

**Final review required.**

------------------------------------------------------------------------

# 16. Required failure scenarios and expected behavior

The implementation and architecture document must explicitly cover these
scenarios.

  -----------------------------------------------------------------------
  Scenario                            Expected behavior
  ----------------------------------- -----------------------------------
  API crashes before DB transaction   No accepted order or outbox event
  commits                             is committed

  API crashes after DB commit, before On restart, rebuild order book from
  memory update                       PostgreSQL

  API crashes after DB commit, before Outbox row remains pending and is
  Kafka publish                       published later

  Publisher crashes before Kafka      Event remains retryable
  acknowledgement                     

  Publisher crashes after Kafka       Event may be published again;
  acknowledgement, before marking     consumer deduplicates
  published                           

  Consumer receives duplicate event   Processed-event check prevents
                                      duplicate logical processing

  External API times out              Retry with same event ID
                                      idempotency key

  External API succeeds, consumer     Redelivery calls API with same
  crashes before DB record            idempotency key and gets stable
                                      result

  Consumer crashes before offset      Kafka redelivers; idempotency makes
  commit                              it safe

  Permanent event failure             Durable DLQ/failure route, then
                                      commit original offset

  Kafka unavailable                   Outbox remains pending; API can
                                      still accept orders while
                                      PostgreSQL is available

  PostgreSQL unavailable              API cannot safely accept orders;
                                      return service error and do not
                                      acknowledge success

  Consumer rebalance                  Stop/finish in-flight work safely;
                                      do not commit unfinished offsets

  Shutdown during outbox publication  Lease expires/recovery makes event
                                      publishable again
  -----------------------------------------------------------------------

------------------------------------------------------------------------

# 17. Important trade-offs and constraints

1.  **Modular monolith instead of microservices:** the assignment
    explicitly allows one codebase and does not require independently
    deployed services.
2.  **PostgreSQL as source of truth:** the order book is an in-memory
    runtime structure reconstructed from persisted active orders.
3.  **Heap + FIFO + HashMap:** gives efficient best-price access, FIFO
    within a price, and direct price-level lookup.
4.  **Single matching owner per market:** avoids pretending that
    independent in-memory books across replicas remain consistent.
5.  **Transactional Outbox:** closes the database/Kafka dual-write gap.
6.  **At-least-once:** realistic across independent database, Kafka, and
    HTTP systems; duplicates are handled with idempotency.
7.  **Prisma:** used for persistence and migrations, but kept out of the
    domain layer.
8.  **No real exchange:** a mock API is sufficient and explicitly
    allowed.
9.  **No Kubernetes manifests:** deployment-readiness behavior and
    considerations are documented instead.

------------------------------------------------------------------------

# 18. Scope guardrails --- do not build these unless explicitly approved

-   Microservices with separate repositories.
-   Redis or another cache for the order book.
-   Event sourcing.
-   Full CQRS infrastructure.
-   A generic plugin/event framework.
-   A complex retry-topic topology before the basic consumer works.
-   Distributed matching across API replicas.
-   Real exchange adapters.
-   User authentication and authorization.
-   Wallets, balances, deposits, withdrawals, or settlement.
-   Market orders and advanced order types.
-   Kubernetes manifests or Helm charts.
-   UI/frontend.
-   Premature optimization without measurements.

------------------------------------------------------------------------

# 19. Final requirement traceability checklist

Use this checklist during the final review.

  -----------------------------------------------------------------------
  PDF requirement                     Planned implementation
  ----------------------------------- -----------------------------------
  API receives buy/sell orders        Phase 6

  API validates orders                Phases 1 and 6

  Price priority                      Phases 2--3

  FIFO ordering                       Phases 2--3

  Partial execution                   Phase 3

  Explain data structures             Sections 5 and `ARCHITECTURE.md`

  Explain time complexity             Section 5.5 and `ARCHITECTURE.md`

  Publish order event when accepted   Phases 5 and 7

  Kafka consumer                      Phase 9

  Call mock external API              Phases 8--9

  Handle failed API calls             Phase 9

  Retries                             Phases 7 and 9

  Duplicate messages                  Phase 9

  Consumer failures                   Phases 9--11

  Explain offsets                     Section 8.6 and `ARCHITECTURE.md`

  Explain processing guarantees       Section 8.6 and `ARCHITECTURE.md`

  Prevent event loss after DB save    Transactional Outbox, Phases 5 and
                                      7

  Explain consumer scaling            Section 8.8

  Preserve ordering where necessary   Sections 8.3, 8.4, and 8.8

  Kubernetes suitability              Phase 10 and `ARCHITECTURE.md`

  Graceful shutdown                   Phase 10

  Health checks                       Phase 10

  Source code                         All phases

  README local instructions           Phases 0 and 12

  Automated matching tests            Phases 2--3

  Automated async tests               Phases 7--11

  Architecture/design document        Phase 12

  Docker Compose Kafka                Phase 7 and Phase 12

  Mock instead of real exchange       Phase 8

  Single codebase allowed             Section 3

  Kubernetes manifests not required   Section 11
  -----------------------------------------------------------------------

------------------------------------------------------------------------

## 20. Instruction to the coding agent

Start with **Phase 0 only**.

Do not implement Phase 1 or later until Phase 0 has been presented for
review and approved. If the repository already contains a working setup,
inspect it and make the smallest necessary changes rather than
rebuilding it. At the end of the phase, provide:

-   summary of work;
-   files created/changed;
-   commands executed and results;
-   acceptance criteria checklist;
-   open questions or risks;
-   confirmation that implementation has stopped for review.
