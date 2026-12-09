# Architecture

External applications own user authentication, recipients and preferences. Application API keys authorize notification routing and application-scoped setup.

```text
services/
  gateway-service/src/
    common/               # guards, decorators, DTOs, errors and crypto
    infrastructure/       # database/migrations, discovery, messaging, Redis, HTTP clients
    modules/              # applications, api-keys, provider-configurations,
                          # notifications, outbox, webhooks, templates, documentation
  template-service/src/
    infrastructure/database/  # TypeORM connection and migrations
    modules/templates/        # routes, schemas, service, repository and entity
  email-service/src/      # app/main, consumers, SMTP provider
  push-service/src/       # app/main, consumers, Firebase provider
  webhook-service/src/    # app/main, consumer, signed HTTP provider
packages/
  contracts/src/          # shared types and wire contracts; no runtime dependencies
  runtime/src/            # config, discovery, HTTP, logging, messaging, service clients
compose.yml               # production services
dev.compose.yml           # development services and infrastructure
test.compose.yml          # live integration test overlay
tests/
  system/                 # scenarios exercising multiple services
  fixtures/               # local synthetic SMTP/webhook receiver
docs/                     # architecture, setup, API, deployment and testing
scripts/                  # optional HTTP helper and repository tooling
```

## Ownership and imports

Environment loading and parsing belong to `packages/runtime/src/config/`. Services consume `@dns/runtime/config`. The HTTP CLI takes explicit target and credential-file arguments; the workspace boundary check rejects direct environment reads or dotenv imports elsewhere in application source. Tests may supply environment values before module loading or override the shared config explicitly.

The gateway owns application identity, proof-bound activation grants, expiring API keys, credential audit events, encrypted provider configurations, notification status, outbox and webhook records. Signed operator requests replace the former shared provisioning token. Activation consumption and key lifecycle changes commit atomically with their audit records in PostgreSQL. Each feature owns its repository. The database infrastructure owns pool lifecycle, transaction retries and notification schema migrations. Repositories participating in one operation receive the same transaction connection: accepting a notification commits its outbox entry atomically; a terminal notification result commits its webhook event atomically. The outbox publisher owns its polling lifecycle independently of request handlers.

The template service owns template storage, versioning and migrations. Delivery services own provider integrations and entry points. The webhook service is an independent workspace and image; it does not build the gateway.

Services import shared contracts and technical runtime packages through public package exports. They never import another service’s files or dependencies. Runtime does not import services or own business persistence. Contracts contain only types. Packages emit ESM for workers and CommonJS for the Nest gateway. Both outputs are generated from the same source; no source alias into another workspace is needed.

The gateway exposes the existing HTTP API. Services communicate through internal HTTP endpoints protected by the worker secret and versioned RabbitMQ messages. Ports, Compose service names and database/volume identities remain unchanged by the folder refactor.

## Reliability and isolation

PostgreSQL is authoritative for application identity, notification state and outgoing events. Redis is used for rate limiting and documentation caching. Gateway replicas claim outbox rows using leases and `SKIP LOCKED`, publish with RabbitMQ confirmations and mandatory routing, then mark publication complete. A crash after publication can cause a duplicate queue message; durable worker claims prevent simultaneous processing of the same notification.

Workers retry provider failures up to four total attempts. Successful push tokens are persisted and excluded from later attempts. Completed results travel with retry messages during status-service outages so a status retry does not repeat provider submission. Pending notification payloads are encrypted and cleared when terminal; encrypted configuration versions are retained for accepted jobs.

Provider delivery remains at least once: if a worker crashes after a provider accepts a send but before that result can be recorded, a later attempt can submit it again. API idempotency does not eliminate this provider-side failure window.
