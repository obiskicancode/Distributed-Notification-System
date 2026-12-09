# Development setup

Run commands from the repository root. Requires Docker Compose, Node.js 22+ and pnpm 10.24.0.

Copy `.env.example` to `.env`. Replace the worker secret, RabbitMQ password and database credentials. Set `PROVISIONING_TOKEN` to a strong operator secret of at least 32 characters. Set `APPLICATION_ENCRYPTION_KEY` to base64-encoded random key material of at least 32 bytes. Exactly 32 bytes are used directly; longer decoded keys are reduced with SHA-256 to a 32-byte AES key. Back up this key securely: it encrypts provider credentials and pending notification payloads; replacing it without migrating ciphertext makes those records unreadable. Application onboarding and configuration happen through HTTP; no operator CLI is required.

```sh
make up-build
```

`infra/compose/development.yml` runs the gateway, template service, email/push workers, webhook worker, MySQL, Redis, RabbitMQ and Consul. Application containers use Docker service hosts. Infrastructure and worker HTTP ports bind to localhost; expose only the gateway through HTTPS when deploying. For local processes, use localhost connection hosts and `SERVICE_DISCOVERY_USE_LOCALHOST=true`. External backends do not need CORS; `ALLOWED_ORIGINS` is optional.

MySQL initializes `notification_service` and `template_service`. The gateway applies versioned, restart-safe notification schema DDL under an advisory lock. The template service runs TypeORM migrations; automatic schema synchronization is disabled. For an existing MySQL volume, apply the new database grants before starting the gateway:

```sh
docker compose -f infra/compose/development.yml exec -T mysql sh -c \
  'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot' < infra/mysql/init.sql
```

When upgrading from the old development system, stop old workers and discard or archive legacy email/push queue contents before starting the new workers. Version 1 messages referencing local users are incompatible and are rejected to dead-letter queues. Start Compose with `--remove-orphans` to remove the retired user container. Legacy user/template tables are not used by version 2; new application templates live in `application_templates`.

If Redis logs a memory-overcommit warning on Linux, enable it on the Docker host with `sudo sysctl vm.overcommit_memory=1`. Persist the setting in `/etc/sysctl.d/` if appropriate for the host.

For host development, install dependencies with `pnpm install --frozen-lockfile` and run `pnpm build:packages` before building individual services. See [API setup](api.md) for HTTP onboarding.

Application code reads configuration through `@dns/runtime/config`. The runtime loads the root `.env` once, whether commands start at the workspace root or inside a service; existing process variables take precedence. Restart services after changing environment values. `.env.example` lists shared application settings, container initialization settings, and optional HTTP client/seed settings. SMTP and Firebase credentials are configured per application through the API; JWT settings are not used by this system.
