# Development setup

Run commands from the repository root. Requires Docker Compose, Node.js 22+ and pnpm 10.24.0.

Copy `.env.example` to `.env`. Replace the worker secret, RabbitMQ password and database credentials. Configure the operator Ed25519 public key in `OPERATOR_PUBLIC_KEY`; its private key stays on the operator’s machine. See [API onboarding](api.md) for key generation, signed registration and single-use activation. Set `APPLICATION_ENCRYPTION_KEY` to base64-encoded random key material of at least 32 bytes. Exactly 32 bytes are used directly; longer decoded keys are reduced with SHA-256 to a 32-byte AES key. Back up this key securely: it encrypts provider credentials and pending notification payloads; replacing it without migrating ciphertext makes those records unreadable. Application onboarding and configuration happen through HTTP; no operator CLI is required.

For a fresh database volume, start PostgreSQL and create the template database before starting the application:

```sh
docker compose --env-file .env -f dev.compose.yml up -d --wait postgres
docker compose --env-file .env -f dev.compose.yml exec postgres sh -c 'createdb -U "$POSTGRES_USER" -O "$POSTGRES_USER" template_service'
make up-build
```

Run `createdb` only when `template_service` does not already exist. If you change the database name in `TEMPLATE_SERVICE_DB`, use that name instead.

The default application ports are gateway `3003`, template `3004`, email `3005`, push `3006`, and webhook `3007`. Set the corresponding `*_SERVICE_PORT` values in `.env` to override them; Compose uses those values for both host mappings and container listeners. Pass the gateway origin explicitly to CLI commands with `--url`; see the [operator](operator-guide.md) and [application-owner](application-guide.md) guides.

`dev.compose.yml` runs the gateway, template service, email/push workers, webhook worker, PostgreSQL, Redis, RabbitMQ and Consul. Application containers use Docker service hosts. Infrastructure and worker HTTP ports bind to localhost; expose only the gateway through HTTPS when deploying. For local processes, use localhost connection hosts and `SERVICE_DISCOVERY_USE_LOCALHOST=true`. External backends do not need CORS; `ALLOWED_ORIGINS` is optional.

On a fresh volume, the PostgreSQL image creates the database named by `POSTGRES_DB` (`notification_service` by default). Create `template_service` manually using the command above; there is no database initialization script. The gateway applies versioned, restart-safe notification schema DDL under an advisory lock. The template service runs TypeORM migrations; automatic schema synchronization is disabled. Local PostgreSQL uses `postgres:17-alpine`, stores data in the new `postgres-data` volume, and listens on localhost port 5433 by default. Set `POSTGRES_PORT` in `.env` to use another host port; container URLs still use port 5432. `POSTGRES_USER`, `POSTGRES_PASSWORD`, and `POSTGRES_DB` configure initialization; keep both database URLs consistent with these credentials.

This migration starts with empty PostgreSQL databases. Existing MySQL data and volumes are not converted or deleted. Stop the old stack with `docker compose --env-file .env -f dev.compose.yml down --remove-orphans` and start the new stack with `make up-build`. Do not use `down -v` if you need to retain database volumes. The image applies `POSTGRES_USER`, `POSTGRES_PASSWORD`, and `POSTGRES_DB` only when initializing a fresh volume; changing them later does not update existing databases or credentials. Production requires separately provisioned PostgreSQL databases and `postgresql://` URLs in the VPS application's `.env`. [Production deployment](deployment.md#production)

When upgrading from the old development system, stop old workers and discard or archive legacy email/push queue contents before starting the new workers. Version 1 messages referencing local users are incompatible and are rejected to dead-letter queues. Start Compose with `--remove-orphans` to remove the retired user container. Legacy user/template tables are not used by version 2; new application templates live in `application_templates`.

If Redis logs a memory-overcommit warning on Linux, enable it on the Docker host with `sudo sysctl vm.overcommit_memory=1`. Persist the setting in `/etc/sysctl.d/` if appropriate for the host.

For host development, install dependencies with `pnpm install --frozen-lockfile` and run `pnpm build:packages` before building individual services. See [API setup](api.md) for HTTP onboarding.

Application code reads configuration through `@dns/runtime/config`. The runtime loads the root `.env` once, whether commands start at the workspace root or inside a service; existing process variables take precedence. Restart services after changing environment values. `.env.example` lists server settings and container initialization settings. CLI target addresses and credential files are explicit command arguments, and the sample template seeder has been removed. SMTP and Firebase credentials are configured per application through the API; JWT settings are not used by this system.
