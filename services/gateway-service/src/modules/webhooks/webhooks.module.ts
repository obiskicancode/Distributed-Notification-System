import { Module } from "@nestjs/common"
import { OutboxModule } from "../outbox/outbox.module"
import { WebhooksController } from "./webhooks.controller"
import { WebhooksInternalController } from "./internal.controller"
import { WebhooksRepository } from "./webhooks.repository"
@Module({
  imports: [OutboxModule],
  controllers: [WebhooksController, WebhooksInternalController],
  providers: [WebhooksRepository],
  exports: [WebhooksRepository],
})
export class WebhooksModule {}
