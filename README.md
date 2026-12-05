# Distributed Notification System

A notification gateway for external applications. Applications own user authentication, destination addresses/device tokens, consent and notification preferences. This service authenticates application API keys, renders application-scoped templates, and routes email/push delivery through RabbitMQ.

There are no local user accounts, registration/login endpoints, or recipient synchronization. API keys belong on application backends, not in browsers or mobile applications.

## Development setup

Copy `.env.example` to `.env`. Replace the worker secret, RabbitMQ password and database credentials. Set `PROVISIONING_TOKEN` to a strong operator secret of at least 32 characters. Set `APPLICATION_ENCRYPTION_KEY` to base64-encoded random key material of at least 32 bytes. Exactly 32 bytes are used directly; longer decoded keys are reduced with SHA-256 to a 32-byte AES key. Back up this key securely: it encrypts provider credentials and pending notification payloads; replacing it without migrating ciphertext makes those records unreadable. Application onboarding and configuration happen through HTTP; no operator CLI is required.

```sh
make up-build
```

`dev.compose.yml` runs the gateway, template service, email/push workers, webhook worker, MySQL, Redis, RabbitMQ and Consul. Application containers use Docker service hosts. Infrastructure and worker HTTP ports bind to localhost; expose only the gateway through HTTPS when deploying. For local processes, use localhost connection hosts and `SERVICE_DISCOVERY_USE_LOCALHOST=true`. External backends do not need CORS; `ALLOWED_ORIGINS` is optional.

MySQL initializes `notification_service` and `template_service`. The gateway applies versioned, restart-safe notification schema DDL under an advisory lock. The template service runs TypeORM migrations; automatic schema synchronization is disabled. For an existing MySQL volume, apply the new database grants before starting the gateway:

```sh
docker compose -f dev.compose.yml exec -T mysql sh -c \
  'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot' < mysql/init.sql
```

When upgrading from the old development system, stop old workers and discard or archive legacy email/push queue contents before starting the new workers. Version 1 messages referencing local users are incompatible and are rejected to dead-letter queues. Start Compose with `--remove-orphans` to remove the retired user container. Legacy user/template tables are not used by version 2; new application templates live in `application_templates`.

If Redis logs a memory-overcommit warning on Linux, enable it on the Docker host with `sudo sysctl vm.overcommit_memory=1`. Persist the setting in `/etc/sysctl.d/` if appropriate for the host.

## HTTP setup: register, configure and send

Open [Swagger UI](http://localhost:3000/docs). The complete setup is available through its endpoints, or directly from your backend. There are no local user accounts or login flows.

Three credentials serve different purposes:

| Credential                  | Header                 | Access                                                                                          |
| --------------------------- | ---------------------- | ----------------------------------------------------------------------------------------------- |
| Operator provisioning token | `X-Provisioning-Token` | Register applications, list applications, set quotas/enablement, recover management access      |
| Application management key  | `X-API-Key`            | Manage its own settings, keys, providers, templates and webhooks; also send/query notifications |
| Application delivery key    | `X-API-Key`            | Send/query notifications and read its templates; cannot change setup or issue keys              |

The deployment operator supplies the provisioning token to authorized callers. Keep it separate from application keys and the worker's `INTERNAL_SERVICE_SECRET`. Swagger's **Authorize** dialog has entries for `provisioning-token` and `application-key`.

1. Register your application using the provisioning token:

   ```http
   POST /api/v1/applications
   X-Provisioning-Token: <operator-provisioning-token>
   Content-Type: application/json

   {"name":"Orders app","rate_limit":100}
   ```

   The response contains `data.application` and `data.key`. Save `data.key.api_key`, the application's initial **management** key. Key secrets are returned only when created and stored as hashes. Registration and key issuance commit atomically.

2. Use the management key to configure the application:

   ```http
   PUT /api/v1/applications/me/configurations/email
   X-API-Key: <management-key>
   Content-Type: application/json

   {
     "host":"smtp.example.com",
     "port":587,
     "secure":false,
     "require_tls":true,
     "user":"smtp-user",
     "password":"replace-me",
     "from":"Orders <notifications@example.com>"
   }
   ```

   For Firebase use `PUT /api/v1/applications/me/configurations/push`:

   ```json
   {
     "project_id": "firebase-project-id",
     "client_email": "service-account@example.iam.gserviceaccount.com",
     "private_key": "-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
   }
   ```

   For result webhooks use `PUT /api/v1/applications/me/configurations/webhook`:

   ```json
   { "url": "https://your-app.example.com/webhooks/notifications" }
   ```

   Omitting `secret` generates a signing secret, returned once as `data.signing_secret`. Save it in the receiving backend. You may supply a secret of at least 32 characters instead. GET endpoints never return passwords, private keys or signing secrets.

3. Create templates with the management key, as described below.

4. Create a delivery key for the application backend:

   ```http
   POST /api/v1/applications/me/keys
   X-API-Key: <management-key>
   Content-Type: application/json

   {"role":"delivery"}
   ```

   Store the returned `data.api_key` on your backend and use it to send notifications. Your application continues handling its own user authentication and recipient preferences.

Configuration PUT requests create encrypted versions. Accepted jobs retain their pinned version after updates or deactivation. SMTP credentials must be supplied together; both can be omitted for an unauthenticated relay. Production requires TLS. Delivery clients are task-scoped, preventing SMTP/Firebase client reuse between applications. Provider credentials never enter RabbitMQ messages.

## Management endpoint reference

All paths below start with `/api/v1`. Management endpoints use the application's management key, deriving ownership from that key. Clients cannot choose another application's ID in a header or body.

| Method     | Path                                                   | Purpose                                                      |
| ---------- | ------------------------------------------------------ | ------------------------------------------------------------ |
| GET        | `/applications/me`                                     | Read application settings                                    |
| PATCH      | `/applications/me`                                     | Update the application name                                  |
| DELETE     | `/applications/me`                                     | Disable the application and its keys; accepted jobs continue |
| GET / POST | `/applications/me/keys`                                | List key metadata / issue a delivery or management key       |
| DELETE     | `/applications/me/keys/{key_id}`                       | Revoke an owned key immediately                              |
| GET        | `/applications/me/configurations`                      | List active provider/webhook configuration metadata          |
| GET        | `/applications/me/configurations/{kind}`               | Read safe configuration details without secrets              |
| PUT        | `/applications/me/configurations/email`                | Set or rotate SMTP settings                                  |
| PUT        | `/applications/me/configurations/push`                 | Set or rotate Firebase settings                              |
| PUT        | `/applications/me/configurations/webhook`              | Set URL and rotate/generate signing secret                   |
| DELETE     | `/applications/me/configurations/{kind}`               | Deactivate configuration for new jobs/events                 |
| GET        | `/applications/me/webhook-deliveries`                  | List delivery outcomes, attempts and errors                  |
| GET        | `/applications/me/webhook-deliveries/{event_id}`       | Inspect a delivery and its event payload                     |
| POST       | `/applications/me/webhook-deliveries/{event_id}/retry` | Requeue a failed webhook without resending its notification  |

`kind` is `email`, `push` or `webhook`. Paginated listings accept `limit` (1–100, default 25) and `offset` (default 0) and return `data.items` plus `data.pagination`. Notification lists are available to both key roles at `GET /notifications`, with optional `status` and `notification_type` filters.

Operator endpoints require the provisioning token:

| Method | Path                                  | Purpose                                                      |
| ------ | ------------------------------------- | ------------------------------------------------------------ |
| POST   | `/applications`                       | Register application and initial management key              |
| GET    | `/applications`                       | Paginated application listing                                |
| GET    | `/applications/{application_id}`      | Inspect application, including disabled applications         |
| PATCH  | `/applications/{application_id}`      | Set name, `rate_limit` or `enabled`                          |
| POST   | `/applications/{application_id}/keys` | Issue a replacement key; defaults to management for recovery |

If a management key is lost or all keys are revoked, recover through the operator key-issuance endpoint. If the application was disabled, first set `enabled:true` using the operator PATCH endpoint. No database access or CLI is necessary.

Rate limits belong to the application and are shared across all its keys and gateway replicas. The default is 100 requests per minute. Application management keys cannot raise their own quota. Provisioning calls have a separate limit of 30 authenticated calls per source IP per minute.

Existing keys created before management roles were introduced remain delivery keys. Use operator recovery to issue management keys for existing applications. Rotate by creating a replacement, updating callers, and revoking the old key. Revocation is checked against MySQL on each request.

The optional `scripts/application.mjs` operator CLI remains available for maintenance. It is not part of the required setup flow; its `key APPLICATION_ID management` command can issue a management key when operating directly against the database.

## Templates

Authenticate template requests with `X-API-Key`. Template writes require a management key; delivery keys can read templates. Each application sees only its own templates. The same code can exist independently in different applications and channels.

```sh
curl http://localhost:3000/api/v1/templates/ \
  -H "X-API-Key: $MANAGEMENT_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"name":"order_confirmation","type":"EMAIL","subject":"Order {{order_number}}","body":"<p>Hello {{name}}, your order is confirmed.</p>"}'
```

Templates use Mustache variables. `type` is `EMAIL` or `PUSH`. Optional push fields are `image_url`, `action_url`, and string-valued `metadata`.

Creating an existing template code/channel creates the next version. PATCH by template UUID also creates a new immutable version and returns it. GET by code selects the latest version; append `/VERSION` to select one explicitly. Supply `?type=PUSH` for push templates (`EMAIL` is the default). Deleting a version does not change already accepted jobs because they contain a template snapshot.

Swagger calls the single-item path parameter `template_identifier`: it is the template code for GET and template UUID for PATCH/DELETE.

## Send and track notifications

```sh
curl http://localhost:3000/api/v1/notifications/send \
  -H "X-API-Key: $NOTIFICATION_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{
    "request_id":"order-123-confirmation",
    "notification_type":"email",
    "recipient":{"email":"ada@example.com"},
    "template_code":"order_confirmation",
    "variables":{"name":"Ada","order_number":"123"}
  }'
```

For push, set `notification_type` to `push` and `recipient` to `{"push_tokens":["device-token"]}`. Supply exactly one email address or 1–100 unique push tokens, matching the selected channel. Variables must be strings. Optional `priority` is an integer from 0 to 10; values above 5 select high Firebase priority. Optional `template_version` pins a particular version; otherwise the latest is pinned at acceptance.

A 202 response contains `data.notification_id`. Acceptance means the notification and outgoing queue entry are committed to MySQL. It does not mean the provider has accepted or delivered the message.

```sh
curl http://localhost:3000/api/v1/notifications/NOTIFICATION_ID \
  -H "X-API-Key: $NOTIFICATION_API_KEY"
```

Statuses are `queued`, `processing`, `sent`, `partially_sent`, and `failed`. `sent` means SMTP/FCM acceptance, not inbox arrival or device display. `partially_sent` means some push tokens succeeded and others exhausted retries. `accepted` counts provider-accepted destinations. Status responses contain metadata, never recipient addresses, device tokens, provider credentials or internal delivery IDs.

`request_id` is scoped to the authenticated application and channel. Retrying the same payload returns the original notification; reusing the key with different data returns 409. Idempotency persists for as long as the notification record is retained. Status history currently has no automatic expiry; establish an operator retention policy before a production rollout.

## Signed result webhooks

Configure an application webhook with `PUT /api/v1/applications/me/configurations/webhook` and its management key:

```json
{ "url": "https://your-app.example.com/webhooks/notifications" }
```

The endpoint generates a signing secret and returns it once as `data.signing_secret` when `secret` is omitted. Save it in the receiving application's backend. You can supply your own secret of at least 32 characters. Provider credentials and webhook signing secrets are separate.

Terminal results generate `notification.sent`, `notification.partially_sent`, or `notification.failed` events:

```json
{
  "id": "event-uuid",
  "type": "notification.sent",
  "created_at": "2026-12-05T12:00:00.000Z",
  "data": {
    "notification_id": "notification-uuid",
    "application_id": "application-uuid",
    "request_id": "order-123-confirmation",
    "notification_type": "email",
    "status": "sent"
  }
}
```

The `data` object is the full notification status record. Headers:

- `X-Notification-Event-ID`: stable event UUID, reused on retries.
- `X-Notification-Timestamp`: Unix timestamp in seconds, refreshed per attempt.
- `X-Notification-Signature`: `v1=` followed by hex HMAC-SHA256 of `timestamp + "." + rawRequestBody`, keyed by the application's webhook secret.

Verify the signature against the exact raw body using constant-time comparison. Reject timestamps outside an appropriate replay window (for example five minutes), deduplicate by event ID, and return 2xx only after storing/accepting the event. Webhooks are delivered at least once; duplicate events are possible.

Webhook delivery runs on a separate queue with up to eight attempts at 20-second intervals. Failure does not resend the original email/push. Events are signed using the configuration pinned when the terminal event is created. Webhook outcomes remain in `webhook_deliveries`; failed jobs can be inspected and retried through the application management endpoints. Redrive keeps the same event ID and pinned endpoint/signing configuration, and starts a new retry generation so stale messages/results cannot affect it. Change a failing endpoint/configuration before future sends; retry of an existing event intentionally uses its original settings.

Production webhook destinations must use HTTPS, resolve to public addresses and contain no URL credentials. Redirects are not followed, and the validated DNS address is pinned for each connection. For a development-only local receiver, set `WEBHOOK_ALLOW_PRIVATE=true`; production ignores this flag.

## Reliability and isolation

MySQL is authoritative for application identity, notification state and outgoing events. Redis is used for rate limiting and documentation caching. Gateway replicas claim outbox rows using leases and `SKIP LOCKED`, publish with RabbitMQ confirmations and mandatory routing, then mark publication complete. A crash after publication can cause a duplicate queue message; durable worker claims prevent simultaneous processing of the same notification.

Workers retry provider failures up to four total attempts. Successful push tokens are persisted and excluded from later attempts. Completed results travel with retry messages during status-service outages so a status retry does not repeat provider submission. Pending notification payloads are encrypted and cleared when terminal; encrypted configuration versions are retained for accepted jobs.

Provider delivery remains at least once: if a worker crashes after a provider accepts a send but before that result can be recorded, a later attempt can submit it again. API idempotency does not eliminate this provider-side failure window.

## Swagger and validation

The unified UI is at [http://localhost:3000/docs](http://localhost:3000/docs), with JSON at [http://localhost:3000/docs/json](http://localhost:3000/docs/json). Authorize using `application-key` and the complete key, without a Bearer prefix. The UI and `/health` are public. Internal worker endpoints are excluded from the public spec.

Direct template-service requests require both `x-internal-secret` and `x-application-id`. Email, push and webhook workers expose health endpoints; there are no direct HTTP send endpoints. The gateway caches complete merged specs for 60 seconds and marks uncached partial results with `X-Documentation-Unavailable-Services`.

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

Database integration tests require a dedicated empty test database and `TEST_NOTIFICATION_SERVICE_DB`. They exercise real MySQL transactions, concurrent idempotency/outbox claims, API key revocation, encrypted tenant configuration, partial push retries and durable status recovery. They never connect to an SMTP or Firebase provider. The webhook integration check starts a temporary local HTTP receiver.

Optional broker/Redis checks:

```sh
TEST_RABBITMQ_URL=amqp://user:password@localhost:5672 pnpm test:broker
TEST_REDIS_PORT=6379 pnpm test
```

Use disposable infrastructure for integration checks. Unit/HTTP tests mock delivery providers; real SMTP/FCM delivery requires valid application credentials and an authorized destination.

## Local end-to-end delivery check

The optional fixture overlay starts an SMTP sink and a webhook receiver that deliberately fails each event's first attempt. It uses synthetic destinations and never contacts a real delivery provider.

```sh
docker compose -f dev.compose.yml -f tests/fixtures.compose.yml up -d integration-fixture gateway-service webhook-service
RUN_LIVE_INTEGRATION=true pnpm test:live
docker compose -f dev.compose.yml -f tests/fixtures.compose.yml stop integration-fixture
docker compose -f dev.compose.yml -f tests/fixtures.compose.yml rm -f integration-fixture
docker compose -f dev.compose.yml up -d gateway-service webhook-service
```

The check uses only HTTP endpoints for registration, key creation, provider/webhook configuration and template setup. It creates two temporary applications, verifies their independent SMTP settings and template ownership, tests idempotency/status isolation, verifies webhook signatures and retries, and removes its application records. The final Compose command restores the default private-webhook restriction.
