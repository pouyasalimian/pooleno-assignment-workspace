# Mock Execution API

Standalone NestJS test dependency for the order-service Kafka consumer. It provides an idempotent execution endpoint and configurable transient/permanent failure modes. Results are kept in memory and reset when this process restarts.

## Quick start

From the repository root:

```bash
cd mock-api
pnpm install
cp .env.example .env
pnpm start:dev
```

The service listens on port `3001` by default. Its endpoint is `POST /mock/v1/executions`; it requires an `Idempotency-Key` header. The order-service consumer uses this endpoint automatically when `MOCK_API_BASE_URL` points to it.

Set `MOCK_API_FAILURE_MODE` to `none`, `transient`, or `permanent` to exercise consumer recovery. See [architecture and failure guarantees](../docs/ARCHITECTURE.md#consumer-idempotency-and-offsets).

Run `pnpm test`, `pnpm typecheck`, `pnpm lint`, and `pnpm build` from this directory.
