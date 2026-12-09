# Deployment

Run commands from the repository root. Development uses `make up-build` (`dev.compose.yml`); it starts the application and local infrastructure. Moving Compose files does not change its project name, service names or named volumes. Do not use `make clean` to upgrade: it removes volumes.

The production manifest is `compose.yml`. It expects a pre-existing external Docker network named `backend` and external PostgreSQL, Redis and RabbitMQ configured in root `.env.production`; it starts Consul and the five application services. Review the host bindings and put the gateway behind HTTPS; restrict infrastructure and worker access.

```sh
docker compose --env-file .env.production -f compose.yml build
docker compose --env-file .env.production -f compose.yml up -d
```

For registry deployments, set an image reference for each service through your deployment override before using `pull` and `up --no-build`. The supplied production manifest builds locally; CI’s deployment step also builds on the server.

Set the operator Ed25519 public key, application encryption key and internal worker secret before startup. Keep the operator private key outside application containers. The old shared provisioning token is no longer accepted. Migrations preserve existing applications and API keys; new registrations require proof-bound activation. Preserve the encryption key when upgrading and back it up with the databases. See [setup](setup.md) for encryption-key rules and legacy database grants, [API](api.md) for key roles, and [architecture](architecture.md) for delivery guarantees. Gateway and template-service migrations run at startup.

Each image installs its service’s production dependencies and includes the two compiled workspace packages. Source files and dependencies from other services are not runtime dependencies.
