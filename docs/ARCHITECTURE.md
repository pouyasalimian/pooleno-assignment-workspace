# Architecture

## Services and process boundaries

The repository has two NestJS projects. `order-service` runs an HTTP API and outbox publisher in one process, plus a separate Kafka consumer process. `mock-api` is a separate HTTP application used by the consumer as an external execution dependency.

```mermaid
flowchart LR
  Client --> API[Order API]
  API -->|single PostgreSQL transaction| DB[(PostgreSQL)]
  DB -->|leased pending rows| Outbox[Outbox publisher]
  Outbox --> Kafka[(Kafka)]
  Kafka --> Consumer[Order consumer]
  Consumer --> Mock[Mock execution API]
  Consumer --> DB
```

The order-service source follows DDD and Clean Architecture boundaries:

- `domain` contains order/trade models, value objects, and matching structures without NestJS or persistence dependencies.
- `application` contains use cases and ports.
- `api` contains HTTP controllers, DTOs, and response mapping and is composed through `ApiModule`.
- `infrastructure` contains Prisma, Kafka, external HTTP, repository, and process-worker adapters.
- Nest modules wire the use cases to ports and adapters. The API and consumer have separate entry points.

## Order placement and matching

`POST /api/v1/orders` validates a limit-order DTO and calls `PlaceOrderUseCase`. Per-market in-process locking serializes matching in this service instance. The matching engine calculates a plan without mutating the live book. One PostgreSQL transaction writes the incoming order, changed resting orders, trades, and `ORDER_ACCEPTED` outbox event. Only after commit does the process apply the plan to its in-memory book.

On startup, active orders load in `(createdAt, id)` order to restore FIFO priority. The book is process-local and is not coordinated across API replicas.

### Matching data structures and complexity

Let `P` be the number of price levels on one side, `M` the number of resting orders examined, and `K` the number of levels emptied.

| Operation                               | Complexity                                           | Structure                                               |
| --------------------------------------- | ---------------------------------------------------- | ------------------------------------------------------- |
| Best price lookup                       | O(1)                                                 | Heap root                                               |
| Add order at an existing price          | Expected O(1)                                        | Price map and linked FIFO                               |
| Add a new price level                   | O(log P)                                             | Heap insertion                                          |
| Remove order at best price              | O(1), plus O(log P) when its level empties           | FIFO head and heap root                                 |
| Find and remove an arbitrary heap level | O(P) lookup + O(log P) repair                        | General heap removal; not on the normal best-level path |
| Match through examined orders/levels    | O(M + K log P) when levels empty; O(M + 1) otherwise | Priority-ordered level cursor and FIFO queues           |
| Restore active orders                   | O(N log P) worst case                                | Insert N orders into their side books                   |

The priority cursor enumerates the binary heap without mutating it and uses an auxiliary heap. Explicit consistency assertions are test/development checks, not part of the production matching hot path. See [matching details](MATCHING.md).

## PostgreSQL model

All financial values use `NUMERIC(38,8)`, represented in the domain as integer `bigint` units at a fixed scale of eight decimal places.

| Table              | Purpose and relationships                                                                                                                                                              |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `orders`           | Current order state, including original and remaining quantity. One order can be referenced by many trades as buyer or seller. Indexed by market/status/side/price and creation order. |
| `trades`           | Executions reference one buy order and one sell order. Deleting referenced orders is restricted.                                                                                       |
| `outbox_events`    | Durable event payload plus publication attempts, retry schedule, and lease fields. `aggregate_id` identifies its order but is not a database foreign key.                              |
| `processed_events` | Event ID primary key records consumer success or durable permanent failure, external reference, and last error.                                                                        |

```mermaid
erDiagram
  ORDERS ||--o{ TRADES : buyer
  ORDERS ||--o{ TRADES : seller
  ORDERS {
    uuid id PK
    string market
    enum side
    decimal price
    decimal quantity
    decimal remaining_quantity
    enum status
  }
  TRADES {
    uuid id PK
    uuid buy_order_id FK
    uuid sell_order_id FK
    decimal price
    decimal quantity
  }
  OUTBOX_EVENTS {
    uuid id PK
    uuid aggregate_id
    jsonb payload
    timestamp published_at
  }
  PROCESSED_EVENTS {
    uuid event_id PK
    enum status
    string external_reference
  }
```

`OutboxEvent.aggregateId` is a logical order reference without an enforced foreign key. `Order.sequence` is nullable and currently unused; FIFO restoration relies on `createdAt` then `id`.

Prisma schema and migrations live in `order-service/prisma`.

## Event contract, outbox, and delivery guarantees

The outbox publishes versioned `ORDER_ACCEPTED` envelopes. The top-level `eventId` is the stable UUID used in the Kafka header and consumer idempotency key. `partitionKey` is the market and becomes the Kafka message key.

```json
{
  "eventId": "<uuid>",
  "eventType": "ORDER_ACCEPTED",
  "eventVersion": 1,
  "occurredAt": "<ISO timestamp>",
  "aggregateId": "<order uuid>",
  "aggregateType": "ORDER",
  "partitionKey": "BTC-USD",
  "data": {
    "orderId": "<order uuid>",
    "market": "BTC-USD",
    "side": "BUY",
    "type": "LIMIT",
    "price": "65000.25",
    "quantity": "0.01"
  }
}
```

The publisher claims ready rows in a serializable transaction using a lease, closes the transaction, then publishes to Kafka and marks each row published. A database acknowledgement failure after Kafka accepts the message can cause republishing; the stable event ID allows the consumer to deduplicate. Expired leases let another publisher recover abandoned work. Retries use bounded exponential backoff; events at the attempt limit stay visible with `lastError` for operator review.

Kafka partitioning preserves order for messages with the same market key when they are published in sequence. Multiple publishers can still publish events for one market out of order when leases overlap or expire. The service therefore promises at-least-once event delivery, not global ordering or exactly-once transport.

## Consumer, idempotency, and offsets

The consumer validates the envelope, checks `processed_events`, and calls the external execution client using `eventId` as the idempotency key. After successful external execution it stores a `SUCCEEDED` record, then commits the next Kafka offset. A duplicate event with an existing processed record skips the external effect and commits.

Transient failures receive bounded exponential backoff with jitter. Once attempts are exhausted, the handler throws a retriable error and leaves the offset uncommitted, so Kafka redelivers from the last committed offset. Permanent event failures are written to the DLQ, recorded as `FAILED`, and then the source offset is committed. If the process loses the database write after the external system succeeds, redelivery repeats the request with the same idempotency key.

The mock API stores idempotency results in memory. Its deduplication survives consumer retries while that mock process remains alive, but a mock API restart clears its state. A real external service must provide durable idempotency for the same crash window to remain protected across its own restarts.

## Scaling and ordering assumptions

- Run one active matching owner per market. In-memory books and locks do not coordinate multiple API replicas; concurrent writers for the same market can diverge.
- The outbox can run in multiple API replicas because rows are claimed with database leases. Stable IDs handle duplicate publication, but overlapping leases can reorder same-market events.
- A Kafka consumer group scales across topic partitions. Each consumer instance processes one partition at a time; the local Compose broker defaults to six partitions.
- Increasing partition count or adding consumers does not remove ordering constraints within one partition. Keep the market key stable if market-local ordering is needed.

## Lifecycle, health, and deployment

Both Nest processes enable shutdown hooks. The API stops the outbox poller and waits up to `SHUTDOWN_GRACE_PERIOD_MS`; an unfinished claim is recoverable when its lease expires. The consumer stops polling and waits within the same grace period; an unfinished message remains uncommitted. The API HTTP request timeout is `HTTP_REQUEST_TIMEOUT_MS`.

| Process  | Liveness                                 | Readiness              | Metrics                  |
| -------- | ---------------------------------------- | ---------------------- | ------------------------ |
| API      | `/api/v1/health/live`                    | `/api/v1/health/ready` | `/api/v1/health/metrics` |
| Consumer | `/health/live` on `CONSUMER_HEALTH_PORT` | `/health/ready`        | `/health/metrics`        |

API readiness checks PostgreSQL, Kafka, and completion of order-book restoration. Consumer readiness follows Kafka group membership. Metrics are in-memory per-process counters/gauges, not a Prometheus endpoint. The API reports outbox backlog; consumer metrics include lag, retries, and outcomes.

For Kubernetes, deploy API/outbox and consumer as separate workloads, probe their respective liveness/readiness URLs, and set pod termination grace longer than `SHUTDOWN_GRACE_PERIOD_MS`. Keep one matching owner per market unless a distributed coordination design is introduced. The mock API is a development/test dependency, not a production exchange integration.

## Health behavior and failure cases

- PostgreSQL is required for order acceptance; a failed transaction returns an error and does not report an accepted order.
- Kafka can be unavailable while PostgreSQL still commits orders and outbox rows. Publication resumes when Kafka returns; readiness reports Kafka as down.
- An API crash after commit but before in-memory apply is repaired by startup book reconstruction.
- A publisher crash before Kafka acknowledgement leaves the row retryable after lease recovery. A crash after Kafka acknowledgement can duplicate publication.
- Consumer crashes before offset commit cause redelivery. Processed-event records and external idempotency keys protect the logical effect.
- Permanent failures are sent to the DLQ and recorded before committing the source offset.

Automated failure coverage is described alongside the relevant test phases in the [implementation plan](IMPLEMENTATION_PLAN.md).
