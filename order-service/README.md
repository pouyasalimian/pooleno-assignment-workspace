# Pooleno Order Service

NestJS and TypeScript starter for the Pooleno order-processing code challenge. The implementation scope and required sequence are in [`../IMPLEMENTATION_PLAN.md`](../IMPLEMENTATION_PLAN.md).

## Local infrastructure

PostgreSQL is managed manually. Start only Kafka with:

```bash
docker compose up -d
```

Kafka is available to host processes at `localhost:9092`. Stop it with `docker compose down`.

## Application setup

Requirements: Node.js 24, pnpm 10, and PostgreSQL.

```bash
pnpm install
cp .env.example .env
pnpm db:generate
pnpm db:migrate
pnpm start:dev
```

The initial Prisma schema and migrations will be added in the implementation phases. Health endpoints are `GET /api/v1/health/check` and `GET /api/v1/health/status`.
