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

The initial order, trade, outbox, and processed-event schema is in Prisma migrations. The domain uses `NUMERIC(38,8)` to match its fixed eight-place precision. Health endpoints are `GET /api/v1/health/check` and `GET /api/v1/health/status`.

For PostgreSQL integration tests, create a dedicated test database, copy `.env.test.example` to `.env.test`, set `TEST_DATABASE_URL`, and apply the migration to that database with `DATABASE_URL="$TEST_DATABASE_URL" pnpm db:deploy`. Then run `pnpm test:integration`.
