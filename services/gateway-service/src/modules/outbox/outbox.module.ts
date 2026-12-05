import { Module } from "@nestjs/common"
import { MessagingModule } from "../../infrastructure/messaging/messaging.module"
import { OutboxRepository } from "./outbox.repository"
import { OutboxPublisher } from "./outbox.publisher"
@Module({
  imports: [MessagingModule],
  controllers: [],
  providers: [OutboxRepository, OutboxPublisher],
  exports: [OutboxRepository],
})
export class OutboxModule {}
