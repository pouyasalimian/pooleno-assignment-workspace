# Order Service

NestJS order API, matching engine, transactional outbox publisher, and standalone Kafka consumer. The service uses PostgreSQL and Kafka from the repository root Compose file; the external execution dependency is [`mock-api`](../mock-api/README.md).

## Quick start

From the repository root, start PostgreSQL and Kafka with `docker compose up -d`. Then, from this directory:

```bash
pnpm install
cp .env.example .env
pnpm db:generate
pnpm db:deploy
pnpm start:dev
```

Run the mock API in another terminal, then start the consumer with `pnpm start:consumer:dev`. API routes use `/api/v1`; Swagger is at `/swagger` in development.

## Checks

- Unit: `pnpm test`
- PostgreSQL integration: copy `.env.test.example` to `.env.test`, export its variables (`set -a; source .env.test; set +a`), apply migrations to the dedicated test database with `DATABASE_URL="$TEST_DATABASE_URL" pnpm db:deploy`, then run `pnpm test:integration`
- PostgreSQL/Kafka E2E: `pnpm test:e2e` (uses application use cases and Kafka directly; no HTTP API calls)
- Quality: `pnpm typecheck`, `pnpm lint`, `pnpm build`

## More

- [System architecture and data/event contracts](../docs/ARCHITECTURE.md)
- [End-to-end HTTP, outbox, Kafka, and consumer flow](../docs/REQUEST_LIFECYCLE.md)
- [Implementation plan](../docs/IMPLEMENTATION_PLAN.md)
- [Financial precision policy](../docs/DOMAIN.md)
- [Matching structures and complexity](../docs/MATCHING.md)
