# Matching data structure complexity

`BinaryHeap` accepts a comparator that determines which item is at the
root. `peek` is O(1); `push` and `pop` are O(log P). Its general `remove`
looks up an item in O(P) and repairs the heap in O(log P). The matching
path removes the best level through `dequeueBestOrder`, so ordinary empty
best-level pruning can use the heap root; the general remove operation is
available for other callers and tests.

`FifoQueue` is a linked queue. Reading, appending, and removing its head
are O(1), with no array shifting. `PriceLevel` stores one normalized price
and its FIFO orders. `PriceSide` uses a max-heap for bids and a min-heap
for asks, plus a map keyed by `Price.key` (the scaled integer `bigint`
serialized as decimal digits). Reusing a level is expected O(1); creating
a level is expected O(1) map work plus O(log P) heap insertion. Removing
the final best-price order removes its map entry and heap level. Its map
lookup is expected O(1); heap removal is O(log P) when the removed level
is the root.

`assertConsistent` is an explicit O(P + N) test/development check over
price levels and queued orders; it is not called on the production hot
path.

## Matching plan complexity and behavior

`MatchingEngine.plan` walks only the opposite side's best-first price
levels and the FIFO orders it actually touches. For L examined levels,
the heap-index cursor costs O(L log L); consuming M resting orders costs
O(M). When K levels are emptied, L is at most K + 1 (the additional level
can be partially consumed or the first non-crossing level), so the
matching cost is O(M + K log P) when K is positive, or O(M + 1) when no
level is emptied. Resting the incoming order at a previously unused price
adds O(log P). The engine does not mutate the live book and accepts
injectable time and trade-id factories so callers and tests can make the
result deterministic.

`OrderBook.apply` validates that the plan belongs to the same book and
revision, and that planned resting orders are still at the expected
price-time positions. It then updates or removes those queue heads,
prunes emptied levels, and rests the incoming order if quantity remains.
It does so only when explicitly called, allowing a caller to commit a
database transaction between planning and applying. Applying a plan costs
O(M + K log P) in the matching path, plus O(log P) to create a new
incoming price level when needed. Stale plans fail before the book is
mutated.

Each `OrderBook` is an in-memory owner for one market. Callers restoring
persisted orders must supply them in original FIFO order (for example,
`createdAt` then `id`). The book itself does not coordinate concurrent
processes; the planned service must keep one active matching owner per
market.
