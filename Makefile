# ----------------------------
# Help
# ----------------------------
help:
	@echo "Available make commands:"
	@echo "  build                - Build all Docker services"
	@echo "  build-gateway-service - Build only the gateway service"
	@echo "  build-email-service   - Build only the email service"
	@echo "  build-template-service- Build only the template service"
	@echo "  build-user-service    - Build only the user service"
	@echo "  build-push-service    - Build only the push service"
	@echo "  up                   - Start all services in detached mode"
	@echo "  up-build             - Start all services with build"
	@echo "  down                 - Stop all services"
	@echo "  restart              - Restart all services"
	@echo "  logs                 - Show logs for all services"
	@echo "  logs-gateway         - Show logs for gateway service"
	@echo "  logs-email           - Show logs for email service"
	@echo "  logs-template        - Show logs for template service"
	@echo "  logs-user            - Show logs for user service"
	@echo "  logs-push            - Show logs for push service"
	@echo "  logs-rabbitmq        - Show logs for rabbitmq"
	@echo "  logs-mysql           - Show logs for mysql"
	@echo "  clean                - Remove containers and prune system"
	@echo "  ps                   - List running containers"
	@echo "  shell-gateway        - Shell into gateway service"
	@echo "  shell-email          - Shell into email service"
	@echo "  shell-template       - Shell into template service"
	@echo "  shell-user           - Shell into user service"
	@echo "  shell-push           - Shell into push service"
	@echo "  shell-mysql          - MySQL shell"
	@echo "  rebuild-gateway      - Rebuild and restart gateway service"
	@echo "  rebuild-email        - Rebuild and restart email service"
	@echo "  rebuild-template     - Rebuild and restart template service"
	@echo "  rebuild-user         - Rebuild and restart user service"
	@echo "  rebuild-push         - Rebuild and restart push service"
	@echo "  health               - Check health of all services"
	@echo "  infra                - Start infrastructure services only (MySQL, RabbitMQ, Redis, Consul)"
# ----------------------------
# Docker management (production)
# ----------------------------
build:
	docker compose -f dev.compose.yml build

# Build single services
build-gateway-service:
	docker compose -f dev.compose.yml build gateway-service

build-email-service:
	docker compose -f dev.compose.yml build email-service

build-template-service:
	docker compose -f dev.compose.yml build template-service

build-user-service:
	docker compose -f dev.compose.yml build user-service

build-push-service:
	docker compose -f dev.compose.yml build push-service

up:
	docker compose -f dev.compose.yml up -d

up-build:
	docker compose -f dev.compose.yml up -d --build

down:
	docker compose -f dev.compose.yml down

restart:
	docker compose -f dev.compose.yml restart

logs:
	docker compose -f dev.compose.yml logs -f

logs-gateway:
	docker compose -f dev.compose.yml logs -f gateway-service

logs-email:
	docker compose -f dev.compose.yml logs -f email-service

logs-template:
	docker compose -f dev.compose.yml logs -f template-service

logs-user:
	docker compose -f dev.compose.yml logs -f user-service

logs-push:
	docker compose -f dev.compose.yml logs -f push-service

logs-rabbitmq:
	docker compose -f dev.compose.yml logs -f rabbitmq

logs-mysql:
	docker compose -f dev.compose.yml logs -f mysql

clean:
	docker compose -f dev.compose.yml down -v
	docker system prune -f

ps:
	docker compose -f dev.compose.yml ps

# ----------------------------
# Single service shells
# ----------------------------
shell-gateway:
	docker compose -f dev.compose.yml exec gateway-service sh

shell-email:
	docker compose -f dev.compose.yml exec email-service sh

shell-template:
	docker compose -f dev.compose.yml exec template-service sh

shell-user:
	docker compose -f dev.compose.yml exec user-service sh

shell-push:
	docker compose -f dev.compose.yml exec push-service sh

shell-mysql:
	docker compose -f dev.compose.yml exec mysql mysql -u template_user -p

# ----------------------------
# Infrastructure services (for local development)
# ----------------------------
infra:
	docker compose -f dev.compose.yml up -d mysql rabbitmq redis consul
	@echo "Infrastructure services started. Access:"
	@echo "  MySQL:    localhost:3306"
	@echo "  RabbitMQ: localhost:5672 (Management: http://localhost:15672)"
	@echo "  Redis:    localhost:6379"
	@echo "  Consul:   http://localhost:8500"

# ----------------------------
# Rebuild specific service
# ----------------------------
rebuild-gateway:
	docker compose -f dev.compose.yml build --no-cache gateway-service
	docker compose -f dev.compose.yml up -d gateway-service

rebuild-email:
	docker compose -f dev.compose.yml build --no-cache email-service
	docker compose -f dev.compose.yml up -d email-service

rebuild-template:
	docker compose -f dev.compose.yml build --no-cache template-service
	docker compose -f dev.compose.yml up -d template-service

rebuild-user:
	docker compose -f dev.compose.yml build --no-cache user-service
	docker compose -f dev.compose.yml up -d user-service

rebuild-push:
	docker compose -f dev.compose.yml build --no-cache push-service
	docker compose -f dev.compose.yml up -d push-service

# ----------------------------
# Health check
# ----------------------------
health:
	@echo "Checking service health..."
	@curl -f http://localhost:3000/health || echo "Gateway Service: DOWN"
	@curl -f http://localhost:3001/health || echo "Email Service: DOWN"
	@curl -f http://localhost:3002/health || echo "Template Service: DOWN"
	@curl -f http://localhost:3003/health || echo "Push Service: DOWN"
	@curl -f http://localhost:3004/health || echo "User Service: DOWN"
