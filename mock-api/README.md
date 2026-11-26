# Pooleno Mock API

Standalone NestJS service that simulates an external order execution API for local consumer integration. It does not connect to an exchange, PostgreSQL, or Kafka.

## Run locally

Requirements: Node.js 24 and pnpm 10.

```bash
pnpm install
cp .env.example .env
pnpm start:dev
```

The service listens on `http://localhost:3001`. Its endpoint is `POST /mock/v1/executions` and it requires the `Idempotency-Key` header. The request body is:

```json
{
  "orderId": "aebbc7d2-5e55-4d89-87e5-f08e6c3e8d99",
  "market": "BTC-USD",
  "side": "BUY",
  "type": "LIMIT",
  "price": "65000.25",
  "quantity": "0.01"
}
```

Repeating a key with the same body returns the same result and an `Idempotency-Replayed: true` response header. Reusing a key with different request data returns `409 Conflict`.

## Failure modes

- `MOCK_API_FAILURE_MODE=none` succeeds by default.
- `MOCK_API_FAILURE_MODE=transient` returns `503` for the first `MOCK_API_TRANSIENT_FAILURES` calls for a key, then succeeds on retry.
- `MOCK_API_FAILURE_MODE=permanent` always returns `422`.

Successful idempotency results are kept in memory for this mock process. Restarting it clears that state.

Run `pnpm test`, `pnpm typecheck`, `pnpm lint`, and `pnpm build` to verify the project.
