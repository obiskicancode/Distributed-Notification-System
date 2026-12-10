# HTTP API

Open [Swagger UI](http://localhost:3003/docs). Operator endpoints use signed requests. Application management and delivery endpoints use `X-API-Key`. There are no client-application user accounts or login flows.

## Credentials and onboarding

| Credential                   | Purpose                                                                                                                            |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Operator Ed25519 private key | Signs registration, quota, recovery, revocation and audit requests; stays on the operator's machine                                |
| Application activation token | Unique to one application and one activation, expires in 15 minutes by default, and requires the registered client's Ed25519 proof |
| Application management key   | Manages its own keys, configuration, templates and webhooks; also sends/queries notifications                                      |
| Application delivery key     | Sends/queries notifications and reads templates; cannot manage keys or read audit events                                           |

The gateway uses the operator's public key to verify requests. A configured `OPERATOR_PUBLIC_KEY_FILE` takes precedence over an inline `OPERATOR_PUBLIC_KEY`. The former shared `PROVISIONING_TOKEN` is no longer accepted. Application credentials and the worker's `INTERNAL_SERVICE_SECRET` are separate. [Operator key setup](operator-guide.md#3-configure-the-gateways-public-key)

1. The application owner generates an **Ed25519 signing key pair** and a separate **X25519 encryption key pair**, keeping both private keys locally. The operator verifies the owner's identity and obtains both public keys through a trusted channel. Accepting replacement public keys anonymously would defeat the theft protection.
2. The operator signs `POST /api/v1/applications` with `name`, optional `rate_limit`, `signing_public_key` and `encryption_public_key`. Optional `expires_in_seconds` is 60–1800; the default is 900. The response contains `data.application` and `data.activation`. The application is pending, and no API key has been issued.
3. The operator delivers the activation grant to the intended owner. It contains `application_id`, `activation_id`, `activation_token`, `challenge`, and `expires_at`. Only a hash of the token secret is stored.
4. The owner signs the activation message with its Ed25519 private key and calls `POST /api/v1/applications/{application_id}/activate`:

   ```json
   {
     "activation_token": "act_<activation-id>.<secret>",
     "signature": "<base64url-Ed25519-signature>"
   }
   ```

5. Successful redemption atomically consumes the grant, activates the application and issues its initial management key. `data.encrypted_key` is an X25519/HKDF-SHA256/AES-256-GCM envelope; it contains **no plaintext API key**. The owner decrypts it locally using its X25519 private key.
6. The owner uses the management key to configure providers/templates and issue a delivery key for its backend. Keep management keys out of normal notification-sending processes.

An unused token alone cannot activate the application. A captured signed redemption request could race the legitimate client and consume the grant, but its response remains encrypted to the registered owner. A consumed grant never returns another key. If the response is lost, the operator must issue a fresh grant; do not retry expecting the plaintext key to be recoverable. TLS is required outside local development. Compromise of the client's private keys requires revocation and re-registration of trusted public keys.

## Signed operator requests

Supply three headers: `X-Operator-Timestamp` (Unix seconds), `X-Operator-Nonce` (fresh UUID), and `X-Operator-Signature` (base64url Ed25519 signature). The timestamp must be within 60 seconds of the gateway clock. Nonces are claimed atomically in PostgreSQL and retained beyond the acceptance window; replayed requests are rejected across gateway replicas. Keep operator and server clocks synchronized.

The UTF-8 message is JSON encoding of this array, with request-body object keys sorted recursively; an absent body is `null`:

```text
["dns-operator-v1", UPPERCASE_METHOD, EXACT_PATH_AND_QUERY, TIMESTAMP_STRING, NONCE, BODY]
```

The path includes `/api/v1` and the exact query string. Sign each request separately. The public runtime helper `operator_message` constructs the canonical message and `sign_proof` signs it. Operator requests are limited to 30 authenticated requests per minute per configured public-key fingerprint. Activation attempts have a separate limit of 30 per source IP per minute.

The activation message is UTF-8 JSON encoding of:

```text
["dns-activation-v1", APPLICATION_ID, ACTIVATION_ID, ACTIVATION_TOKEN, CHALLENGE]
```

Use `activation_message`, `activation_context` and `decrypt_key` from `@dns/runtime/http/credential-proof` for the activation protocol and response decryption. The encrypted key is bound to `dns-activation-key-v1:<application-id>:<activation-id>` as both HKDF context and authenticated data. This is a narrow onboarding protocol, not an OAuth/DPoP implementation.

## CLI guides

The CLI calls the same real HTTP endpoints. It generates keys, signs requests and decrypts activation responses locally. It has no mock mode and does not read the server's `.env` or application runtime config.

- [Operator guide](operator-guide.md): operator key generation, gateway public-key setup, registration, activation reissue/revocation, compromise recovery and auditing.
- [Application-owner guide](application-guide.md): private/public bundles, activation, delivery/management keys, rotation, revocation and provider configuration.

Run `pnpm build:packages` before using `pnpm app --help`. Network commands require an explicit `--url`; signed administrative requests use `--operator-key`, and management requests use `--management-key-file`. Use `--output` to save grants and credentials to new files with mode `0600`. There are no CLI or template-seeding variables in the shared application environment. Templates are created through the authenticated API.

These guides cover a CLI client, not a CLI-only server: your own HTTP client can implement the protocol above. Swagger exposes the endpoints but does not generate cryptographic proofs or decrypt activation responses automatically.

## Key expiry, revocation, rotation and auditing

New management and delivery keys expire after 30 days by default; `expires_in_days` accepts 1–90. Authentication checks expiry, revocation, application enablement and pending activation against PostgreSQL on each request. Existing pre-upgrade keys with no expiry retain their current behavior; rotate them to adopt expiry.

`POST /applications/me/keys/{key_id}/rotate` requires a management key. It issues a replacement with the **same role**, revokes the old key and records both operations in one transaction. The old key stops authenticating immediately after commit; requests already authorized may finish. A key cannot increase its role by rotation. Rotating the management key used for the request is supported: save the returned replacement before making another request.

For deployment overlap, issue a second key, switch the caller, and explicitly revoke the old one. Single-key revocation is idempotent and application-scoped. Key mutations recheck the acting management key inside the transaction, preventing a revoked manager from issuing more keys through an already-started request.

Audit records include key issuance, successful and failed authentication, role-based authorization denial, rotation and revocation; activation issuance, rejection, consumption and revocation; and operator authentication. Events identify actor, application, affected credential ID, timestamp, and request ID/source IP when available. Key metadata includes `expires_at`, `last_used_at`, `revoked_at`, and `replaced_by`. Audit storage never receives raw API keys, token secrets, signatures, private keys, provider credentials or full request bodies. If a lifecycle audit write fails, its credential mutation rolls back.

Management keys can read only their application's events. Signed operators can read global events or filter by application. Delivery keys cannot read audits. There are no HTTP endpoints for modifying or deleting audit records; database administrators still control storage. Define retention/export policies for authentication-event volume and restrict direct database access.

For suspected management-key compromise, use signed operator `DELETE /applications/{application_id}/keys` to revoke **all** keys, including any an attacker created. Then issue a new activation using independently verified public keys. Revoking only the stolen management key does not revoke keys already created with it.

## Management endpoint reference

All paths below start with `/api/v1`. Management endpoints derive ownership from the authenticated key; caller-supplied application headers cannot select another tenant.

| Method       | Path                                                   | Purpose                                                     |
| ------------ | ------------------------------------------------------ | ----------------------------------------------------------- |
| GET / PATCH  | `/applications/me`                                     | Read settings / change the name                             |
| DELETE       | `/applications/me`                                     | Disable application access; accepted jobs continue          |
| GET / POST   | `/applications/me/keys`                                | List safe metadata / issue a management or delivery key     |
| DELETE       | `/applications/me/keys/{key_id}`                       | Revoke an owned key                                         |
| POST         | `/applications/me/keys/{key_id}/rotate`                | Atomically replace and revoke an owned key                  |
| GET          | `/applications/me/audit-events`                        | Read credential audit events                                |
| GET          | `/applications/me/configurations`                      | List active provider/webhook metadata                       |
| GET / DELETE | `/applications/me/configurations/{kind}`               | Read safe details / deactivate configuration                |
| PUT          | `/applications/me/configurations/email`                | Set SMTP configuration                                      |
| PUT          | `/applications/me/configurations/push`                 | Set Firebase configuration                                  |
| PUT          | `/applications/me/configurations/webhook`              | Set webhook URL and signing secret                          |
| GET          | `/applications/me/webhook-deliveries`                  | List webhook delivery outcomes                              |
| GET          | `/applications/me/webhook-deliveries/{event_id}`       | Inspect an owned delivery                                   |
| POST         | `/applications/me/webhook-deliveries/{event_id}/retry` | Requeue a failed webhook without resending the notification |

`kind` is `email`, `push` or `webhook`. Paginated lists accept `limit` (1–100) and `offset` and return `data.items` with `data.pagination`. Both key roles can list notifications with `GET /notifications`, optionally filtering by `status` and `notification_type`. Quotas are operator-controlled and shared by all keys of an application.

## Operator endpoint reference

All of these endpoints require a signed operator request. Application keys and activation tokens cannot authorize them.

| Method      | Path                                                         | Purpose                                                                       |
| ----------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| POST        | `/applications`                                              | Register pending application and issue activation                             |
| GET         | `/applications`                                              | List applications                                                             |
| GET / PATCH | `/applications/{application_id}`                             | Inspect / set name, quota or enablement                                       |
| POST        | `/applications/{application_id}/activations`                 | Reissue onboarding grant or recover management access                         |
| DELETE      | `/applications/{application_id}/activations/{activation_id}` | Revoke an unused grant                                                        |
| DELETE      | `/applications/{application_id}/keys`                        | Revoke all keys after compromise                                              |
| GET         | `/applications/{application_id}/audit-events`                | Inspect application credential events                                         |
| GET         | `/applications/audit-events`                                 | Inspect global credential events, including unknown-key and operator failures |

Issuing a new activation revokes all outstanding unused grants for that application. It does not silently revoke existing API keys; use the explicit key-revocation endpoints when needed. Disabled applications cannot redeem activations; re-enable them through signed operator PATCH before recovery. A pending application's `enabled:true` does not bypass its activation requirement.

## Provider configuration

Use the management key for provider setup, for example:

```http
PUT /api/v1/applications/me/configurations/email
X-API-Key: <management-key>
Content-Type: application/json

{"host":"smtp.example.com","port":587,"secure":false,"require_tls":true,"user":"smtp-user","password":"replace-me"}
```

Firebase configuration requires `project_id`, `client_email` and `private_key`. Webhooks accept `url` and optional `secret`; omitting the secret generates one, returned once as `data.signing_secret`. Save it in the receiving backend. Read endpoints never expose passwords, private keys or signing secrets.

Configuration PUT requests create encrypted versions. Accepted jobs retain their pinned version after configuration changes. SMTP credentials must be supplied together; both can be omitted for an unauthenticated relay. Production requires TLS. SMTP/Firebase clients are task-scoped, and provider credentials never enter RabbitMQ messages.

## Templates

Authenticate template requests with `X-API-Key`. Template writes require a management key; delivery keys can read templates. Each application sees only its own templates. The same code can exist independently in different applications and channels.

```sh
curl http://localhost:3003/api/v1/templates/ \
  -H "X-API-Key: $MANAGEMENT_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"name":"order_confirmation","type":"EMAIL","subject":"Order {{order_number}}","body":"<p>Hello {{name}}, your order is confirmed.</p>"}'
```

Templates use Mustache variables. `type` is `EMAIL` or `PUSH`. Optional push fields are `image_url`, `action_url`, and string-valued `metadata`.

Creating an existing template code/channel creates the next version. PATCH by template UUID also creates a new immutable version and returns it. GET by code selects the latest version; append `/VERSION` to select one explicitly. Supply `?type=PUSH` for push templates (`EMAIL` is the default). Deleting a version does not change already accepted jobs because they contain a template snapshot.

Swagger calls the single-item path parameter `template_identifier`: it is the template code for GET and template UUID for PATCH/DELETE.

## Send and track notifications

```sh
curl http://localhost:3003/api/v1/notifications/send \
  -H "X-API-Key: $NOTIFICATION_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{
    "request_id":"order-123-confirmation",
    "notification_type":"email",
    "from":"Orders <notifications@example.com>",
    "recipient":{"email":"ada@example.com"},
    "template_code":"order_confirmation",
    "variables":{"name":"Ada","order_number":"123"}
  }'
```

For email, the application supplies `from` on every new request. Use a single mailbox, such as `notifications@example.com` or `Orders <notifications@example.com>`, that your SMTP provider permits. The sender is saved with the notification for retries. Existing SMTP credentials can still be used, and emails accepted before this change keep their pinned sender.

For push, set `notification_type` to `push`, set `recipient` to `{"push_tokens":["device-token"]}`, and omit `from`. Supply exactly one email recipient or 1–100 unique push tokens, matching the selected channel. Variables must be strings. Optional `priority` is an integer from 0 to 10; values above 5 select high Firebase priority. Optional `template_version` pins a particular version; otherwise the latest is pinned at acceptance.

A 202 response contains `data.notification_id`. Acceptance means the notification and outgoing queue entry are committed to PostgreSQL. It does not mean the provider has accepted or delivered the message.

```sh
curl http://localhost:3003/api/v1/notifications/NOTIFICATION_ID \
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

## Swagger and validation

The unified UI is at [http://localhost:3003/docs](http://localhost:3003/docs), with JSON at [http://localhost:3003/docs/json](http://localhost:3003/docs/json). Authorize using `application-key` and the complete key, without a Bearer prefix. The UI and `/health` are public. Internal worker endpoints are excluded from the public spec.

Direct template-service requests require both `x-internal-secret` and `x-application-id`. Email, push and webhook workers expose health endpoints; there are no direct HTTP send endpoints. The gateway caches complete merged specs for 60 seconds and marks uncached partial results with `X-Documentation-Unavailable-Services`.
