import type { ConfigurationKind } from "@dns/shared/application/contracts"
import { StoreError } from "@dns/shared/application/store"
import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
} from "@nestjs/common"
import { ApiExcludeController } from "@nestjs/swagger"
import { InternalOnly } from "../../decorators/isInternal.decorator"
import { ApplicationStore } from "../applications/application.service"
import {
  ClaimDeliveryDto,
  CompleteDeliveryDto,
  WebhookResultDto,
} from "./dto/notification-status.dto"

/**
 * Worker-only endpoints for claiming deliveries, recording results, and
 * reading pinned configuration. Excluded from public documentation.
 */
@ApiExcludeController()
@InternalOnly()
@Controller("internal")
export class InternalController {
  constructor(private readonly store: ApplicationStore) {}
  @Post("notifications/:id/claim")
  claim(
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() body: ClaimDeliveryDto,
  ) {
    return this.store.claim_delivery({
      schema_version: 2,
      notification_id: id,
      ...body,
    })
  }
  @Post("notifications/:id/result")
  result(
    @Param("id", new ParseUUIDPipe()) id: string,
    @Body() body: CompleteDeliveryDto,
  ) {
    return this.store.finish_delivery(id, body)
  }
  @Get("applications/:application_id/configurations/:kind/:id")
  configuration(
    @Param("id", new ParseUUIDPipe()) id: string,
    @Param("application_id", new ParseUUIDPipe()) app: string,
    @Param("kind") kind: string,
  ) {
    if (!["email", "push", "webhook"].includes(kind))
      throw new StoreError(400, "Invalid configuration kind")
    return this.store.configuration(id, app, kind as ConfigurationKind)
  }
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
