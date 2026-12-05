import {
  Body,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Controller,
} from "@nestjs/common"

import { WebhooksRepository } from "./webhooks.repository"
import { WebhookResultDto } from "../notifications/dto/notification-status.dto"

import { ApiExcludeController } from "@nestjs/swagger"
import { InternalOnly } from "../../common/decorators/internal.decorator"
@ApiExcludeController()
@InternalOnly()
@Controller("internal")
export class WebhooksInternalController {
  constructor(private readonly store: WebhooksRepository) {}

  @Get("webhooks/:id") webhook(@Param("id", new ParseUUIDPipe()) id: string) {
    return this.store.webhook(id)
  }

  @Post("webhooks/:id/result") webhookResult(
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() body: WebhookResultDto,
  ) {
    return this.store.webhook_result(
      id,
      body.attempt,
      body.success,
      body.error,
      body.generation ?? 1,
    )
  }
}
