# Distributed Notification System

The Nest gateway authenticates clients, forwards user/template requests, and queues email and push notifications. Workers render templates and report delivery results to the gateway. Redis stores user cache entries and notification state; RabbitMQ stores notification work.

## Development

Copy `.env.example` to `.env` and replace the secret placeholders. Configure SMTP and Firebase credentials to send real notifications. With Docker installed, run:

```sh
make up-build
```

All Makefile commands explicitly use `dev.compose.yml`. This file creates the development databases and runs the infrastructure and application services on the same network. Internal ports are bound to localhost for debugging. `compose.yml` remains a separate setup and is not used by these commands.

For services running directly on your host, set database, Redis, RabbitMQ and Consul hosts to `localhost` and set `SERVICE_DISCOVERY_USE_LOCALHOST=true`. Keep it false inside Docker so discovery uses container service names. Development enables TypeORM schema synchronization; do not enable it against a production database.

## Notification API

Client routes require a bearer access token. `POST /api/v1/notifications/send` accepts `notification_type`, `user_id`, `template_code`, `variables`, `request_id`, and optional integer `priority` (0–10). A client can send only for its own user. Workers and trusted integrations authenticate with `x-internal-secret`; the secret must be nonempty at startup.

Request IDs are scoped to the user and notification type. Repeating an ID returns its existing status. An explicit publish failure releases the reservation so the ID can be retried. Retrieve a notification with `GET /api/v1/notifications/:request_id?notification_type=email` (or `push`). The default type is email. Client queries always use the authenticated user's identity. Trusted internal queries must also supply `user_id`.

Only trusted workers can call `POST /api/v1/notifications/:notification_type/status`. Its body requires `request_id`, `user_id`, `delivery_id`, and `status` (`delivered` or `failed`), with optional `timestamp` and `error`. The gateway puts the delivery ID into the queued message and never exposes it in client responses. Unknown or stale deliveries cannot create or overwrite state. Notification records expire after 24 hours.

Deploy the gateway and workers together when adopting this message format. Older queued messages without `user_id` and `delivery_id` are rejected to the dead-letter queue; drain or migrate them before deployment.

User and template service APIs require service authentication when called directly. The gateway forwards the internal credential only from authenticated proxy handlers, and strips client-supplied service credentials from public authentication requests.

Publishing uses broker confirmations and mandatory routing. Workers confirm retry publications before acknowledging originals, dead-letter malformed messages, retry only failed push devices, and preserve completed-delivery metadata while retrying status updates. Delivery remains at least once: a process or network failure between the external provider accepting a send and RabbitMQ recording its acknowledgement can still cause a duplicate. SMTP does not provide a transaction with RabbitMQ.

## Validation

```sh
pnpm install --frozen-lockfile
pnpm type-check
pnpm lint
pnpm build:all
pnpm test
pnpm test:e2e
pnpm test:runtime
```

The runtime tests load the compiled worker applications and exercise direct-service authentication and email changes without connecting to a database or delivery provider. HTTP tests use the real gateway guard and controller with isolated dependencies.

Optional live integration checks use disposable infrastructure, never a production database:

```sh
TEST_REDIS_PORT=6379 pnpm test
TEST_RABBITMQ_URL=amqp://user:password@localhost:5672 pnpm test:broker
```

Use an isolated RabbitMQ instance: the broker test declares the application's email and push queues. Redis tests create and remove a process-scoped test key.
