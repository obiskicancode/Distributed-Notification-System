import { Module } from "@nestjs/common"
import { OutboxModule } from "../outbox/outbox.module"
import { WebhooksModule } from "../webhooks/webhooks.module"
import { ProviderConfigurationsModule } from "../provider-configurations/provider-configurations.module"
import { NotificationsController } from "./notifications.controller"
import { NotificationsInternalController } from "./internal.controller"
import { NotificationsRepository } from "./notifications.repository"
import { NotificationsService } from "./notifications.service"
@Module({
  imports: [OutboxModule, WebhooksModule, ProviderConfigurationsModule],
  controllers: [NotificationsController, NotificationsInternalController],
  providers: [NotificationsRepository, NotificationsService],
  exports: [],
})
export class NotificationsModule {}
