# Pooleno Order Processing Challenge

This repository contains two NestJS applications for a small order-processing system:

- [`order-service`](order-service/README.md) accepts limit orders, matches them, stores trades and outbox events in PostgreSQL, publishes events to Kafka, and runs a Kafka consumer.
- [`mock-api`](mock-api/README.md) simulates an external execution service with idempotency and configurable failure modes.

## Run locally

Requirements: Node.js 24 and pnpm 10. The root Compose file starts PostgreSQL and Kafka; the mock API and order service run as separate Nest processes.

```bash
docker compose up -d
cd order-service
pnpm install
cp .env.example .env
pnpm db:generate
pnpm db:deploy
pnpm start:dev
```

In another terminal, start the mock API:

```bash
cd mock-api
pnpm install
cp .env.example .env
pnpm start:dev
```

Start the standalone consumer in a third terminal after the mock API is running:

```bash
cd order-service
pnpm start:consumer:dev
```

The API listens on `http://localhost:3000`; Swagger is available at `/swagger` in development. Kafka and PostgreSQL use the local Compose ports `9092` and `5432`.

## Docs and checks

- [Architecture, matching complexity, data model, event delivery, scaling, and operations](docs/ARCHITECTURE.md)
- [End-to-end request, outbox, Kafka, and consumer lifecycle](docs/REQUEST_LIFECYCLE.md)
- [Implementation plan](docs/IMPLEMENTATION_PLAN.md)
- [Domain financial precision](docs/DOMAIN.md)
- [Matching structures and complexity](docs/MATCHING.md)

Run `pnpm test`, `pnpm typecheck`, `pnpm lint`, and `pnpm build` from `order-service` and `mock-api`. PostgreSQL/Kafka integration tests use the dedicated settings in `order-service/.env.test.example`; see the [order-service guide](order-service/README.md).
