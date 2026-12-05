import { Module } from "@nestjs/common"
import { RabbitMQProvider } from "../../providers/rabbitmq.provider"
import { NotificationsController } from "./notifications.controller"
import { InternalController } from "./internal.controller"
import { NotificationsService } from "./notifications.service"
/**
 * Module providing public and internal notification routes.
 */
@Module({
  controllers: [NotificationsController, InternalController],
  providers: [NotificationsService, RabbitMQProvider],
})
export class NotificationsModule {}
