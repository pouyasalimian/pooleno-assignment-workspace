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
pnpm start:dev
```

The initial data model and migrations will be added in their implementation phase. Health endpoints are `GET /api/v1/health/check` and `GET /api/v1/health/status`.
