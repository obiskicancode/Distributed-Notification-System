# Distributed Notification System

A notification gateway for external applications. Your application handles user authentication, recipient addresses/device tokens and preferences. This service uses application API keys to route email and push notifications through application-owned providers, with scoped templates and signed result webhooks.

## Quick start

Copy `.env.example` to `.env` and configure the secrets and credentials described in [development setup](docs/setup.md). Then run:

```sh
make up-build
```

Open [Swagger UI](http://localhost:3000/docs). Register an application with the operator provisioning token, then use its management key to configure SMTP/Firebase, templates, webhooks and delivery keys. Setup is entirely available through HTTP.

## Documentation

- [Setup](docs/setup.md): environment, local development and migrations.
- [API and integration](docs/api.md): registration, management endpoints, templates, sending and webhooks.
- [Architecture and folder structure](docs/architecture.md): ownership, imports and reliability.
- [Deployment](docs/deployment.md): Compose paths, images and persistent data.
- [Testing](docs/testing.md): unit, HTTP, database and system checks.

Services live in `services/`; shared contracts and technical utilities live in `packages/`; Compose files live at the repository root. See [development setup](docs/setup.md) for database creation. Make commands continue to work from the repository root.
