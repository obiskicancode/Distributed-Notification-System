import { Body, Param, ParseUUIDPipe, Post, Controller } from "@nestjs/common"

import { NotificationsRepository } from "./notifications.repository"
import {
  ClaimDeliveryDto,
  CompleteDeliveryDto,
} from "./dto/notification-status.dto"

import { ApiExcludeController } from "@nestjs/swagger"
import { InternalOnly } from "../../common/decorators/internal.decorator"
@ApiExcludeController()
@InternalOnly()
@Controller("internal")
export class NotificationsInternalController {
  constructor(private readonly store: NotificationsRepository) {}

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
}
