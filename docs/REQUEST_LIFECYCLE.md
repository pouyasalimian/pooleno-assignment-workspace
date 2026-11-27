# End-to-end request and event lifecycle

This guide follows one accepted order from the HTTP API through PostgreSQL, the transactional outbox, Kafka, the standalone consumer, and the external execution API. It describes the current implementation and its failure boundaries. The consumer path is asynchronous: the HTTP request finishes before Kafka publication or external execution completes.

## The services and their responsibilities

```text
order-service API process
  HTTP controllers + order placement + matching + PostgreSQL
  also hosts the outbox publisher worker

order-service consumer process
  Kafka consumer + event validation + processed-event repository

mock-api process
  external execution endpoint used by the consumer in this project

PostgreSQL                         Kafka
  orders, trades, outbox events      ORDER_ACCEPTED topic
  processed events                  dead-letter topic for permanent failures
```

The API and outbox publisher share a process. The Kafka consumer is started as a separate Nest process. `mock-api` is another process. PostgreSQL is the durable record for orders, trades, outbox state, and processed event IDs; Kafka transports accepted-order events between the publisher and consumer.

## End-to-end sequence

```mermaid
sequenceDiagram
    autonumber
    actor Client
    participant API as Order API
    participant Match as Matching and order book
    participant DB as PostgreSQL
    participant Publisher as Outbox publisher
    participant Kafka as Kafka broker
    participant Consumer as Kafka consumer process
    participant Processed as Processed event table
    participant External as Mock execution API

    Client->>API: POST order request
    API->>API: Validate DTO and parse domain values
    API->>Match: Place order under market lock
    Match->>Match: Build matching plan without mutating live book
    Match->>DB: Transaction: order + resting updates + trades + outbox row
    DB-->>Match: Commit
    Match->>Match: Apply plan to in-memory book
    Match-->>API: Order result, trades, event ID
    API-->>Client: HTTP 201 response

    loop Poll ready outbox rows
        Publisher->>DB: Claim rows with lease and increment attempts
        DB-->>Publisher: Claimed event batch
        Publisher->>Kafka: Publish keyed ORDER_ACCEPTED envelope
        Kafka-->>Publisher: Broker acknowledgement
        Publisher->>DB: Mark event published and clear lease
    end

    Kafka-->>Consumer: Deliver topic, partition, offset, key, headers, value
    Consumer->>Consumer: Parse and validate event contract
    Consumer->>Processed: Find event ID
    alt New event ID
        Consumer->>External: POST execution with event ID idempotency key
        External-->>Consumer: External reference
        Consumer->>Processed: Record SUCCEEDED and external reference
        Consumer->>Kafka: Commit offset plus one
    else Event ID already recorded
        Processed-->>Consumer: Existing status
        Consumer->>Kafka: Commit offset plus one as duplicate
    end
```

The sequence diagram shows the success path. Outbox retry, consumer retry, and dead-letter behavior are described below. Kafka publication is not part of the HTTP request's database transaction, and the consumer does not send a completion response to the original HTTP caller.

## 1. HTTP request and order acceptance

The client submits a limit order to `POST /api/v1/orders`, for example:

```json
{
  "market": "BTC-USD",
  "side": "BUY",
  "type": "LIMIT",
  "price": "65000.25",
  "quantity": "0.01"
}
```

The Nest global `ValidationPipe` rejects unknown properties and validates the DTO. The controller parses the market, price, and quantity into domain value objects and generates an order UUID. Invalid market or financial values fail before persistence. Price and quantity remain exact decimal values represented internally with scaled integer units.

`PlaceOrderUseCase` acquires the in-process lock for that market. It creates the new order, gets the market's in-memory book (or creates an empty one), and asks `MatchingEngine` for a read-only matching plan. The plan contains the resulting incoming order, changed resting orders, trades, and whether an incoming remainder should rest. Matching and queue behavior are covered in [Matching engine and order queues](MATCHING.md).

The use case then runs one PostgreSQL transaction. It creates the incoming order with its resulting status and remaining quantity, saves any resting orders changed by trades, inserts the trades, and creates the `ORDER_ACCEPTED` outbox row. If the transaction fails, none of those writes commit and the plan is not applied to the in-memory book. After commit, the use case applies the plan and returns the order, trades, and event ID.

The API returns HTTP `201` after that database commit and in-memory apply. Its `accepted: true` response means the order and outbox event have been committed. It does **not** mean that the event has reached Kafka, that the consumer has run, or that the external execution succeeded.

### What is placed in the outbox

The order ID and event ID are separate UUIDs. The event ID is the outbox row ID and is later used as the downstream idempotency key. One `ORDER_ACCEPTED` event is created for the incoming HTTP order, even when that order matched immediately or partially against the local book. The event data describes the original order request (order ID, market, side, type, limit price, and original quantity); it is not a trade event and it is not one event per match.

The envelope contains:

```json
{
  "eventId": "<outbox-event-uuid>",
  "eventType": "ORDER_ACCEPTED",
  "eventVersion": 1,
  "occurredAt": "<ISO-8601 timestamp>",
  "aggregateId": "<order-uuid>",
  "aggregateType": "ORDER",
  "partitionKey": "BTC-USD",
  "data": {
    "orderId": "<order-uuid>",
    "market": "BTC-USD",
    "side": "BUY",
    "type": "LIMIT",
    "price": "65000.25",
    "quantity": "0.01"
  }
}
```

The same JSON envelope is stored in the outbox `payload` JSON column. The outbox row also tracks publication time, attempt count, retry time, lease owner/time, and last error.

## 2. Transactional outbox publication

`OutboxPublisherWorker` runs inside the API process. On startup it begins polling; it also polls immediately. The default configuration polls every 1 second and claims at most 20 rows per batch. A per-process guard prevents overlapping polls in one worker. Each worker instance has its own UUID.

The publisher repository claims rows in a serializable transaction. A row is eligible when it is unpublished, under the configured attempt limit, due for retry, and not held by an unexpired lease. Claiming assigns `lockedBy` and `lockedAt` and increments `attempts`. Expired leases can be reclaimed after a process stops before completing its claim.

For each claimed row, `PublishOutboxBatch` verifies that the stored payload matches the supported `ORDER_ACCEPTED` v1 envelope. It publishes the serialized JSON to the configured order-events topic with:

- **Kafka key:** the market symbol, such as `BTC-USD`;
- **value:** the complete event envelope;
- **headers:** `eventId`, `eventType`, and `eventVersion`.

The Kafka producer waits for acknowledgements from all in-sync replicas (`acks: -1`). After a successful publish, the publisher marks the row with `publishedAt` and clears its lease and retry metadata. The row remains in PostgreSQL as an audit record.

Kafka publication and updating PostgreSQL cannot share one atomic transaction in this implementation. If Kafka accepts a message but the publisher crashes before `publishedAt` is saved, the lease expires and the row can be published again. Downstream processing must therefore tolerate duplicate delivery. The outbox provides durable, retryable **at-least-once publication**, not exactly-once delivery.

### Publisher failures

If payload validation or Kafka publication fails, the publisher records the error, releases the lease, and schedules another attempt using capped exponential backoff. The defaults are 1 second base, 60 seconds maximum, and 10 maximum attempts. When the maximum is reached, the row remains unpublished and is no longer eligible for automatic claiming; it is visible as an outbox backlog/failure requiring operational attention. Outbox exhaustion does not send the event to the consumer DLQ.

If failure recording itself cannot reach PostgreSQL, the row may retain its lease until expiration. It becomes eligible for reclaim after that lease expires. Kafka being unavailable does not undo the already accepted HTTP order because the outbox row was committed with it.

## 3. Kafka transport and ordering

The order-events topic is configured as `KAFKA_ORDER_EVENTS_TOPIC` (default `pooleno.order-events`). The market is used as the message key so Kafka routes messages for a market to the same partition under a stable partitioning configuration. Kafka preserves order within a partition. The consumer group ID is configurable and the consumer subscribes from the beginning when it has no committed offset.

The key groups events by market; it does not by itself guarantee that multiple independent outbox publishers claim and publish every event in strict market order. The current design is built around the service's single active matching owner per market. Kafka is transporting the order-accepted integration event, while PostgreSQL remains the source of truth for order/trade state.

## 4. Consumer validation, idempotency, and external execution

The consumer runs as a separate Nest process (`start:consumer`). It connects to Kafka, joins the configured consumer group, subscribes to the order-events topic, and handles messages with automatic commits disabled. The worker processes one partition at a time per consumer process and explicitly commits each successfully handled message.

For each message, the worker passes its topic, partition, offset, key, value, and `eventId` header to `HandleOrderEventMessage`. The application handler validates JSON structure and the v1 contract, including:

- event UUID, event type/version, aggregate type/ID, and timestamp;
- header event ID agrees with the envelope event ID;
- market agrees with the partition key and event data;
- order ID agrees with aggregate ID;
- side/type and decimal price/quantity have allowed values.

After validation, `ProcessOrderEventUseCase` looks up the event ID in `processed_events`. If a record already exists, no external call is made. The handler returns a duplicate outcome and commits the Kafka offset. This applies to an existing `SUCCEEDED` or `FAILED` record; a failed event has already been dead-lettered before its offset should be committed.

For a new event, the consumer calls the configured external execution endpoint. In this project the adapter sends `POST /mock/v1/executions` to `MOCK_API_BASE_URL`, with the event ID as the `Idempotency-Key` header and the event's order data as the request body. On success, the consumer stores a `SUCCEEDED` row in `processed_events`, including the external reference. Only after that database write succeeds does the handler commit the Kafka offset.

The offset committed is the message offset plus one, which is Kafka's next-record position convention. Consequently, a consumer crash after the external call but before the processed-event write leaves the message uncommitted and causes redelivery. The same event ID is sent again as the idempotency key. If the external system honors that key durably, it returns the prior result rather than performing the side effect twice. The mock API keeps idempotency records in memory, so its replay protection lasts only until that mock process restarts.

Likewise, if `processed_events` is saved but the process crashes before the Kafka offset commit, redelivery finds the existing row, skips the external call, and commits the offset. This is why both the external idempotency key and the processed-event table are used.

## 5. Retry and dead-letter paths

```mermaid
flowchart TD
    MSG[Kafka message received] --> VALID[Validate envelope and event ID header]
    VALID -->|Valid| DEDUPE{Event ID already recorded?}
    DEDUPE -->|Yes| COMMIT[Commit offset plus one]
    DEDUPE -->|No| EXEC[Call external API with event ID key]
    EXEC -->|Success| SAVE[Save SUCCEEDED processed-event row]
    SAVE --> COMMIT
    VALID -->|Permanent invalid event| DLQ[Publish to dead-letter topic]
    DLQ --> FAILROW[Save FAILED processed-event row when event ID is valid]
    FAILROW --> COMMIT
    EXEC -->|Transient error| RETRY[Retry with capped exponential delay and jitter]
    RETRY -->|Attempts remain| EXEC
    RETRY -->|Attempts exhausted| NO_COMMIT[Throw retriable error; leave offset uncommitted]
    NO_COMMIT --> REDO[Kafka redelivers from last committed offset]
```

The consumer defaults to 3 handler attempts with a 500 ms base delay and 10 second maximum. The delay doubles by attempt and adds up to 20% jitter, capped by the configured maximum. Network errors/timeouts, HTTP 5xx, 408, and 429 from the external API are transient. Other non-success HTTP responses are permanent. A malformed success response without an `externalReference` is treated as permanent; invalid JSON response is transient.

When a transient error remains after all handler attempts, the handler throws `RetryableConsumerError`. The worker does not commit the message offset. Kafka retries/re-delivers from the last committed offset according to the consumer's retry/restart behavior. The consumer may therefore repeat the handler attempt sequence for the same event. External idempotency and the processed-event lookup make those redeliveries safe.

Invalid JSON, contract violations, header/envelope ID mismatches, and permanent execution errors are classified as permanent order-event errors. The handler publishes a dead-letter record to `KAFKA_ORDER_EVENTS_DLQ_TOPIC` (default `pooleno.order-events.dlq`) containing the failure, source topic/partition/offset/key, original message value, event ID when valid, and failure timestamp. Its Kafka key is the event ID when available, otherwise the source topic/partition/offset. When a valid event ID exists, it also writes a `FAILED` processed-event record. It commits the original message offset only after the DLQ publication and failure record succeed.

If DLQ publishing or saving the failure record fails, the source offset remains uncommitted and handling is retried. Since DLQ publication, processed-event persistence, and offset commit are separate systems, a crash between them may produce a duplicate DLQ record; the stable key makes the duplicate identifiable, but does not make those systems one atomic transaction. This project does not include a DLQ consumer or automatic replay workflow.

## 6. The mock execution endpoint

The mock API validates the execution payload and requires an `Idempotency-Key`. It fingerprints the request for each key:

- first valid request: returns a deterministic external reference and `COMPLETED` result;
- same key and same body: returns the stored result with `Idempotency-Replayed: true`;
- same key with a different body: returns HTTP 409;
- configured transient mode: returns HTTP 503 for the configured number of attempts, then succeeds;
- configured permanent mode: returns HTTP 422.

Its result, fingerprint, and attempt counters are process-local maps. This is sufficient for local retry demonstrations, but a production external service needs durable idempotency storage for recovery across its own restarts.

## 7. Durable records at the end of a successful path

After a successful order and consumer flow, the records are spread across PostgreSQL and Kafka as follows:

| Record                                   | Created/updated when            | Successful final state                                         |
| ---------------------------------------- | ------------------------------- | -------------------------------------------------------------- |
| `orders` row for incoming order          | HTTP transaction                | Final order status and remaining quantity after local matching |
| `orders` rows for matched resting orders | HTTP transaction                | Reduced remainder or `FILLED` status                           |
| `trades` rows                            | HTTP transaction                | One row for each resting order matched                         |
| `outbox_events` row                      | Same HTTP transaction           | `published_at` set after Kafka acknowledgement                 |
| Kafka order-events record                | Outbox publisher                | Retained according to Kafka topic policy                       |
| `processed_events` row                   | Consumer after external success | `SUCCEEDED` with external reference                            |
| Consumer group offset                    | Consumer after DB write         | Advanced to the next Kafka offset                              |

There is no synchronous completion callback to the original HTTP request. A client can inspect the order and trades through the order-service read endpoints, while downstream execution completion is tracked separately through processed-event persistence and operational logs/metrics.

## 8. Process startup, health, and useful signals

Before the API process accepts traffic, its bootstrap rebuilds active in-memory order books from PostgreSQL. The API's readiness depends on that rebuild and checks PostgreSQL and Kafka availability. The API process also hosts the outbox worker. The standalone consumer exposes its own liveness/readiness endpoints; readiness becomes true after it joins the Kafka consumer group.

Useful signals include:

- API metrics: outbox backlog, published count, publish failures, and latest batch size;
- consumer metrics: ready state, consumer lag, processed/duplicate/dead-lettered counts, retries, and failures;
- structured logs: outbox event IDs and publish results; consumer event ID, topic, partition, offset, outcome, and attempts.

The outbox backlog counts rows with `publishedAt = null`, including rows awaiting retry, held by a lease, or exhausted. Pair backlog with the row's attempts, `nextAttemptAt`, `lastError`, and lock fields to distinguish those states.

## 9. What the successful response guarantees

The HTTP acceptance boundary is the PostgreSQL transaction plus the in-memory book update. The outbox then bridges the committed event to Kafka with retries. The consumer handles Kafka at least once, records idempotency state, invokes the external API, and commits offsets after durable processing. These stages give the system recoverable asynchronous delivery without claiming one distributed exactly-once transaction across PostgreSQL, Kafka, and the external service.

Relevant implementation files:

- `order-service/src/presentation/orders/orders.controller.ts` — HTTP entry point and 201 response.
- `order-service/src/application/orders/place-order.use-case.ts` — market lock, plan, transaction, and apply sequence.
- `order-service/src/infrastructure/persistence/prisma-order-placement-unit-of-work.ts` — transaction-scoped repositories.
- `order-service/src/application/outbox/publish-outbox-batch.use-case.ts` — claim, validate, publish, retry scheduling.
- `order-service/src/infrastructure/outbox/outbox-publisher.worker.ts` — polling lifecycle.
- `order-service/src/infrastructure/kafka/kafka-event.producer.ts` — Kafka producer configuration and acknowledgements.
- `order-service/src/infrastructure/kafka/kafka-order-consumer.worker.ts` — subscription, message handling, manual offset commit.
- `order-service/src/application/consumer/handle-order-event-message.use-case.ts` — retries and DLQ routing.
- `order-service/src/application/consumer/process-order-event.use-case.ts` — validation handoff, deduplication, external execution, and success record.
- `order-service/src/infrastructure/external-api/mock-external-execution.client.ts` and `mock-api/src/mock-execution.service.ts` — external call and mock idempotency behavior.
