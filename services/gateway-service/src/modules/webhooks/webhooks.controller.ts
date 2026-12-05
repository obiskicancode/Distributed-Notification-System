import {
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from "@nestjs/common"
import { ApiTags, ApiOperation, ApiResponse } from "@nestjs/swagger"
import { WebhooksRepository } from "./webhooks.repository"

import type { ApplicationRequest } from "../../common/guards/application.guard"
import { ManagementOnly } from "../../common/decorators/access.decorator"
import { PaginationDto } from "../../common/dto/pagination.dto"
@ApiTags("Webhooks")
@ApiResponse({ status: 400, description: "Invalid request" })
@ApiResponse({ status: 429, description: "Rate limit exceeded" })
@Controller("applications")
export class WebhooksController {
  constructor(private readonly store: WebhooksRepository) {}

  @Get("me/webhook-deliveries")
  @ManagementOnly()
  @ApiOperation({ summary: "List webhook delivery outcomes" })
  async webhooks(
    @Req() request: ApplicationRequest,
    @Query() query: PaginationDto,
  ) {
    return {
      success: true,
      data: await this.store.webhook_page(
        request.application.id,
        query.limit,
        query.offset,
      ),
    }
  }

  @Get("me/webhook-deliveries/:event_id")
  @ManagementOnly()
  @ApiOperation({
    summary: "Inspect a webhook delivery and its signed event payload",
  })
  async webhookDelivery(
    @Req() request: ApplicationRequest,
    @Param("event_id", new ParseUUIDPipe()) id: string,
  ) {
    return {
      success: true,
      data: await this.store.webhook_details(request.application.id, id),
    }
  }

  @Post("me/webhook-deliveries/:event_id/retry")
  @ManagementOnly()
  @HttpCode(202)
  @ApiOperation({
    summary: "Retry a failed webhook",
    description:
      "Queues the same event ID using its pinned endpoint and signing configuration. Does not resend the original notification. Only failed events can be retried.",
  })
  @ApiResponse({ status: 409, description: "Event is not failed" })
  async retryWebhook(
    @Req() request: ApplicationRequest,
    @Param("event_id", new ParseUUIDPipe()) id: string,
  ) {
    return {
      success: true,
      data: await this.store.retry_webhook(request.application.id, id),
    }
  }
}
