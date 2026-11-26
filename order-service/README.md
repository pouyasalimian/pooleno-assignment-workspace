# Pooleno Order Service

NestJS and TypeScript starter for the Pooleno order-processing code challenge. The implementation scope and required sequence are in [`../IMPLEMENTATION_PLAN.md`](../IMPLEMENTATION_PLAN.md).

## Local infrastructure

The repository root Compose file starts PostgreSQL and Kafka:

```bash
cd ..
docker compose up -d
```

PostgreSQL is available at `localhost:5432`, and Kafka at `localhost:9092`. Stop them with `docker compose down`.

## Application setup

Requirements: Node.js 24 and pnpm 10.

```bash
pnpm install
cp .env.example .env
pnpm db:generate
pnpm db:deploy
pnpm start:dev
```

The initial order, trade, outbox, and processed-event schema is in Prisma migrations. The domain uses `NUMERIC(38,8)` to match its fixed eight-place precision. API liveness and readiness endpoints are `GET /api/v1/health/live` and `GET /api/v1/health/ready`; readiness waits for database/Kafka checks and order-book restoration. `GET /api/v1/health/metrics` reports process counters and outbox backlog.

For PostgreSQL integration tests, create a dedicated test database, copy `.env.test.example` to `.env.test`, set `TEST_DATABASE_URL`, and apply the migration to that database with `DATABASE_URL="$TEST_DATABASE_URL" pnpm db:deploy`. Then run `pnpm test:integration`.

The HTTP integration suite starts an in-process Nest HTTP server. Run it with `RUN_HTTP_API_TESTS=1 pnpm test:integration` in an environment that permits loopback sockets.

## Mock external API

The separate mock external API project lives in [`../mock-api`](../mock-api/README.md). It has its own dependencies, configuration, tests, and run scripts.

Order placement persists the incoming order, matching updates, trades, and `ORDER_ACCEPTED` outbox event in one PostgreSQL transaction. The process applies the matching plan to its in-memory books only after commit. At startup, active orders are loaded in `(createdAt, id)` order to restore FIFO priority. Matching requests are serialized per market inside this single process; this lock does not coordinate multiple service instances.

The outbox worker claims rows using typed Prisma queries inside a serializable PostgreSQL transaction, with bounded retry for serialization conflicts, then publishes after the claim transaction has closed. It records a lease for abandoned-claim recovery. It uses `eventId` as a stable event identifier and `partitionKey` (the market) as the Kafka message key. Delivery is at least once: a crash after Kafka acknowledgement and before the database acknowledgement can publish a duplicate with the same event ID. Retries use bounded exponential backoff; rows at the attempt limit retain `lastError` and are parked for operator review. Kafka partition keys preserve partition order for messages sent in sequence, but multiple service instances can claim and publish events for the same market out of order when leases overlap or expire. The local broker enables topic auto-creation and defaults new topics to six partitions.

## HTTP API

All routes use the `/api/v1` prefix. Create a limit order with decimal values represented as strings:

```bash
curl -X POST http://localhost:3000/api/v1/orders \
  -H 'content-type: application/json' \
  -d '{"market":"BTC-USD","side":"BUY","type":"LIMIT","price":"65000.25","quantity":"0.01"}'
```

A successful `201` response means the order changes and its `ORDER_ACCEPTED` outbox event committed to PostgreSQL. It does not mean Kafka or an external service has processed the event. Read endpoints are `GET /api/v1/orders/:id`, paginated `GET /api/v1/orders?page=1&limit=20`, `GET /api/v1/order-book/:market`, and paginated `GET /api/v1/trades?page=1&limit=20`. Pagination limits are 1–100. Invalid input returns a structured `400` response; missing orders return `404`.

## Kafka consumer

The consumer runs as its own entry point with `pnpm start:consumer:dev`. Run PostgreSQL and Kafka, apply the latest Prisma migration with `pnpm db:deploy`, and start the sibling mock API project before starting the consumer. The consumer uses the group `KAFKA_CONSUMER_GROUP_ID`, disables automatic offset commits, and only commits after a durable `SUCCEEDED` or `FAILED` processed-event row; permanent failures are first acknowledged by the configured DLQ topic. Transient failures receive bounded exponential backoff with jitter, then the consumer restarts from the last committed offset.

The consumer exposes liveness and readiness at `http://localhost:3002/health/live` and `/health/ready`, with its in-memory counters at `/health/metrics`. Configure `CONSUMER_HEALTH_PORT`, `HTTP_REQUEST_TIMEOUT_MS`, and `SHUTDOWN_GRACE_PERIOD_MS` for the deployment. On Kubernetes, run API/outbox and consumer as separate workloads, probe the API at `/api/v1/health/live` and `/api/v1/health/ready`, and probe the consumer at `/health/live` and `/health/ready`. Give pods a termination grace period longer than `SHUTDOWN_GRACE_PERIOD_MS`. Multiple API/outbox replicas can publish at least once; preserve the stable event ID and account for the documented possibility of per-market reordering.
