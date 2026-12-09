# Deployment

For local development, run `make up-build`. [Development setup](setup.md)

## Production

The central deployment workflow releases the tested commit after CI passes on `main`. It builds and starts the services with Docker Compose.

The release runs the gateway and template migrations before starting the new services. A migration failure stops the release. Keep schema changes compatible with the running version while the migration runs.

Retain the application encryption key with database backups so restored data remains readable.
