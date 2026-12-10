# Development setup

Run commands from the repository root. Requires Docker Compose, Node.js 22+ and pnpm 10.24.0.

Copy `.env.example` to `.env`. Replace the worker secret, RabbitMQ password and database credentials. Configure the operator Ed25519 public key in `OPERATOR_PUBLIC_KEY`; its private key stays on the operator’s machine. See [API onboarding](api.md) for key generation, signed registration and single-use activation. Set `APPLICATION_ENCRYPTION_KEY` to base64-encoded random key material of at least 32 bytes. Exactly 32 bytes are used directly; longer decoded keys are reduced with SHA-256 to a 32-byte AES key. Back up this key securely: it encrypts provider credentials and pending notification payloads; replacing it without migrating ciphertext makes those records unreadable. Application onboarding and configuration happen through HTTP; no operator CLI is required.

For a fresh database volume, start PostgreSQL and create the template database before starting the application:

```sh
docker compose --env-file .env -f dev.compose.yml up -d --wait postgres
docker compose --env-file .env -f dev.compose.yml exec postgres sh -c 'createdb --maintenance-db="$NOTIFICATION_SERVICE_DB" template_service'
make up-build
```

Run `createdb` only when `template_service` does not already exist. If you change the database name in `TEMPLATE_SERVICE_DB`, use that name instead.

The default application ports are gateway `3003`, template `3004`, email `3005`, push `3006`, and webhook `3007`. Set the corresponding `*_SERVICE_PORT` values in `.env` to override them; Compose uses those values for both host mappings and container listeners. Pass the gateway origin explicitly to CLI commands with `--url`; see the [operator](operator-guide.md) and [application-owner](application-guide.md) guides.

`dev.compose.yml` runs the gateway, template service, email/push workers, webhook worker, PostgreSQL, Redis, RabbitMQ and Consul. Use Docker service hostnames in the connection URLs for containers. For host processes, use localhost and the published host ports in their URLs, and set `SERVICE_DISCOVERY_USE_LOCALHOST=true`. Infrastructure and worker HTTP ports bind to localhost. Expose only the gateway through HTTPS when deploying. External backends do not need CORS. `ALLOWED_ORIGINS` is optional.

Set one URL per connection. `NOTIFICATION_SERVICE_DB` and `TEMPLATE_SERVICE_DB` point to separate PostgreSQL databases. `RABBITMQ_CONNECTION_URL` includes the broker credentials and any virtual host. `REDIS_URL` includes any Redis ACL credentials. Percent-encode special characters in URL usernames and passwords.

On fresh volumes, development Compose initializes the primary PostgreSQL database from `NOTIFICATION_SERVICE_DB` and the RabbitMQ user and virtual host from `RABBITMQ_CONNECTION_URL`. Create the template database using the command above. Local PostgreSQL uses `postgres:17-alpine`, stores data in the `postgres-data` volume, and publishes port 5433 by default. Set `POSTGRES_HOST_PORT` to change the host binding. Container URLs still use port 5432. The gateway applies versioned schema DDL under an advisory lock. The template service uses TypeORM migrations with schema synchronization disabled.

Changing connection URLs does not change credentials in existing database or broker volumes. Preserve the existing credentials when reconciling local configuration. When upgrading from MySQL, PostgreSQL starts with empty databases and the old data stays in its volumes. Stop the old stack with `docker compose --env-file .env -f dev.compose.yml down --remove-orphans` and start the new stack with `make up-build`. Avoid `down -v` when retaining database volumes.

Production uses separately provisioned PostgreSQL databases. Production Compose uses `.env` by default. Set `COMPOSE_ENV_FILES=.env.production` when running it with a separate local production env file. [Production deployment](deployment.md#production)

When upgrading from the old development system, stop old workers and discard or archive legacy email/push queue contents before starting the new workers. Version 1 messages referencing local users are incompatible and are rejected to dead-letter queues. Start Compose with `--remove-orphans` to remove the retired user container. Legacy user/template tables are not used by version 2; new application templates live in `application_templates`.

If Redis logs a memory-overcommit warning on Linux, enable it on the Docker host with `sudo sysctl vm.overcommit_memory=1`. Persist the setting in `/etc/sysctl.d/` if appropriate for the host.

For host development, install dependencies with `pnpm install --frozen-lockfile` and run `pnpm build:packages` before building individual services. See [API setup](api.md) for HTTP onboarding.

Application code reads configuration through `@dns/runtime/config`. The runtime loads the root `.env` once, whether commands start at the workspace root or inside a service; existing process variables take precedence. Restart services after changing environment values. `.env.example` lists server settings and container initialization settings. CLI target addresses and credential files are explicit command arguments, and the sample template seeder has been removed. SMTP and Firebase credentials are configured per application through the API; JWT settings are not used by this system.
