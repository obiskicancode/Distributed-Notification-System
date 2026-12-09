# ----------------------------
# Help
# ----------------------------
help:
	@echo "Available make commands:"
	@echo "  build                - Build all Docker services"
	@echo "  build-gateway-service - Build only the gateway service"
	@echo "  build-email-service   - Build only the email service"
	@echo "  build-template-service- Build only the template service"
	@echo "  build-webhook-service    - Build only the webhook service"
	@echo "  build-push-service    - Build only the push service"
	@echo "  up                   - Start all services in detached mode"
	@echo "  up-build             - Start all services with build"
	@echo "  down                 - Stop all services"
	@echo "  restart              - Restart all services"
	@echo "  logs                 - Show logs for all services"
	@echo "  logs-gateway         - Show logs for gateway service"
	@echo "  logs-email           - Show logs for email service"
	@echo "  logs-template        - Show logs for template service"
	@echo "  logs-webhook            - Show logs for webhook service"
	@echo "  logs-push            - Show logs for push service"
	@echo "  logs-rabbitmq        - Show logs for rabbitmq"
	@echo "  logs-postgres           - Show logs for postgres"
	@echo "  clean                - Remove containers and prune system"
	@echo "  ps                   - List running containers"
	@echo "  shell-gateway        - Shell into gateway service"
	@echo "  shell-email          - Shell into email service"
	@echo "  shell-template       - Shell into template service"
	@echo "  shell-webhook           - Shell into webhook service"
	@echo "  shell-push           - Shell into push service"
	@echo "  shell-postgres          - PostgreSQL shell"
	@echo "  rebuild-gateway      - Rebuild and restart gateway service"
	@echo "  rebuild-email        - Rebuild and restart email service"
	@echo "  rebuild-template     - Rebuild and restart template service"
	@echo "  rebuild-webhook         - Rebuild and restart webhook service"
	@echo "  rebuild-push         - Rebuild and restart push service"
	@echo "  health               - Check health of all services"
	@echo "  infra                - Start infrastructure services only (PostgreSQL, RabbitMQ, Redis, Consul)"
# ----------------------------
# Docker management (production)
# ----------------------------
build:
	docker compose --env-file .env -f infra/compose/development.yml build

# Build single services
build-gateway-service:
	docker compose --env-file .env -f infra/compose/development.yml build gateway-service

build-email-service:
	docker compose --env-file .env -f infra/compose/development.yml build email-service

build-template-service:
	docker compose --env-file .env -f infra/compose/development.yml build template-service

build-webhook-service:
	docker compose --env-file .env -f infra/compose/development.yml build webhook-service

build-push-service:
	docker compose --env-file .env -f infra/compose/development.yml build push-service

up:
	docker compose --env-file .env -f infra/compose/development.yml up -d

up-build:
	docker compose --env-file .env -f infra/compose/development.yml up -d --build

down:
	docker compose --env-file .env -f infra/compose/development.yml down

restart:
	docker compose --env-file .env -f infra/compose/development.yml restart

logs:
	docker compose --env-file .env -f infra/compose/development.yml logs -f

logs-gateway:
	docker compose --env-file .env -f infra/compose/development.yml logs -f gateway-service

logs-email:
	docker compose --env-file .env -f infra/compose/development.yml logs -f email-service

logs-template:
	docker compose --env-file .env -f infra/compose/development.yml logs -f template-service

logs-webhook:
	docker compose --env-file .env -f infra/compose/development.yml logs -f webhook-service

logs-push:
	docker compose --env-file .env -f infra/compose/development.yml logs -f push-service

logs-rabbitmq:
	docker compose --env-file .env -f infra/compose/development.yml logs -f rabbitmq

logs-postgres:
	docker compose --env-file .env -f infra/compose/development.yml logs -f postgres

clean:
	docker compose --env-file .env -f infra/compose/development.yml down -v
	docker system prune -f

ps:
	docker compose --env-file .env -f infra/compose/development.yml ps

# ----------------------------
# Single service shells
# ----------------------------
shell-gateway:
	docker compose --env-file .env -f infra/compose/development.yml exec gateway-service sh

shell-email:
	docker compose --env-file .env -f infra/compose/development.yml exec email-service sh

shell-template:
	docker compose --env-file .env -f infra/compose/development.yml exec template-service sh

shell-webhook:
	docker compose --env-file .env -f infra/compose/development.yml exec webhook-service sh

shell-push:
	docker compose --env-file .env -f infra/compose/development.yml exec push-service sh

shell-postgres:
	docker compose --env-file .env -f infra/compose/development.yml exec postgres sh -c 'psql -U "$$POSTGRES_USER" -d "$$POSTGRES_DB"'

# ----------------------------
# Infrastructure services (for local development)
# ----------------------------
infra:
	docker compose --env-file .env -f infra/compose/development.yml up -d postgres rabbitmq redis consul
	@echo "Infrastructure services started. Access:"
	@echo "  PostgreSQL:    localhost (port configured by POSTGRES_PORT in .env)"
	@echo "  RabbitMQ: localhost:5672 (Management: http://localhost:15672)"
	@echo "  Redis:    localhost:6379"
	@echo "  Consul:   http://localhost:8500"

# ----------------------------
# Rebuild specific service
# ----------------------------
rebuild-gateway:
	docker compose --env-file .env -f infra/compose/development.yml build --no-cache gateway-service
	docker compose --env-file .env -f infra/compose/development.yml up -d gateway-service

rebuild-email:
	docker compose --env-file .env -f infra/compose/development.yml build --no-cache email-service
	docker compose --env-file .env -f infra/compose/development.yml up -d email-service

rebuild-template:
	docker compose --env-file .env -f infra/compose/development.yml build --no-cache template-service
	docker compose --env-file .env -f infra/compose/development.yml up -d template-service

rebuild-webhook:
	docker compose --env-file .env -f infra/compose/development.yml build --no-cache webhook-service
	docker compose --env-file .env -f infra/compose/development.yml up -d webhook-service

rebuild-push:
	docker compose --env-file .env -f infra/compose/development.yml build --no-cache push-service
	docker compose --env-file .env -f infra/compose/development.yml up -d push-service

# ----------------------------
# Health check
# ----------------------------
health:
	@echo "Checking service health..."
	@curl -f http://localhost:3000/health || echo "Gateway Service: DOWN"
	@curl -f http://localhost:3001/health || echo "Email Service: DOWN"
	@curl -f http://localhost:3002/health || echo "Template Service: DOWN"
	@curl -f http://localhost:3003/health || echo "Push Service: DOWN"
	@curl -f http://localhost:3005/health || echo "Webhook Service: DOWN"
