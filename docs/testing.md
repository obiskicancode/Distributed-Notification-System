# Testing

Run commands from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm build:all
pnpm type-check
pnpm lint
pnpm test
pnpm test:e2e
pnpm test:runtime
pnpm test:integration
```

Database integration tests require a dedicated empty test database and `TEST_NOTIFICATION_SERVICE_DB`. Set `TEST_TEMPLATE_SERVICE_DB` to also exercise template migrations and versioning (it may use the same dedicated test database). They exercise real PostgreSQL transactions, concurrent idempotency/outbox claims, concurrent single-use activation and operator nonce consumption, proof verification, encrypted initial-key delivery, API key expiry/rotation/revocation and credential audit trails, encrypted tenant configuration, partial push retries and durable status recovery. They never connect to an SMTP or Firebase provider. The webhook integration check starts a temporary local HTTP receiver.

Optional broker/Redis checks:

```sh
TEST_RABBITMQ_URL=amqp://user:password@localhost:5672 pnpm test:broker
TEST_REDIS_URL=redis://localhost:6379 pnpm test
```

Use disposable infrastructure for integration checks. Unit/HTTP tests mock delivery providers; real SMTP/FCM delivery requires valid application credentials and an authorized destination.

## Local end-to-end delivery check

The optional fixture overlay starts an SMTP sink and a webhook receiver that deliberately fails each event's first attempt. It uses synthetic destinations and never contacts a real delivery provider.

```sh
docker compose --env-file .env -f dev.compose.yml -f test.compose.yml up -d integration-fixture gateway-service webhook-service
RUN_LIVE_INTEGRATION=true TEST_NOTIFICATION_API_URL=http://localhost:3003 TEST_OPERATOR_PRIVATE_KEY_FILE=.secrets/operator-private.pem pnpm test:live
docker compose --env-file .env -f dev.compose.yml -f test.compose.yml stop integration-fixture
docker compose --env-file .env -f dev.compose.yml -f test.compose.yml rm -f integration-fixture
docker compose --env-file .env -f dev.compose.yml up -d gateway-service webhook-service
```

The check uses only HTTP endpoints for registration, key creation, provider/webhook configuration and template setup. It creates two temporary applications, verifies their independent SMTP settings and template ownership, tests idempotency/status isolation, verifies webhook signatures and retries, and removes its application records. The final Compose command restores the default private-webhook restriction.

Unit tests live beside their source. Gateway HTTP tests live in `services/gateway-service/test`; real database checks live in that service’s `test/integration`. Webhook HTTP checks belong to `services/webhook-service/test/integration`. RabbitMQ integration checks belong to `packages/runtime/test/integration`. Cross-service runtime and live scenarios live in `tests/system`; shared test receivers live in `tests/fixtures`.

`pnpm check:boundaries` checks workspace import ownership without starting infrastructure. `pnpm type-check` checks tests too; build commands compile production sources only. Build workspace packages first after changing their exports.

Live integration registration also requires the matching operator private-key file on the test runner (`TEST_OPERATOR_PRIVATE_KEY_FILE`) and its public key configured on the gateway.

`pnpm test:cli` exercises the actual CLI against a temporary local HTTP test receiver, including request signatures, activation decryption, explicit credentials, private file permissions and refusal to overwrite output files. Its fixture does not create production applications. The live-test `TEST_*` variables are test-runner inputs and do not belong in the shared server environment.
