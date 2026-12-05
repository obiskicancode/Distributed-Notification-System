import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Query,
} from "@nestjs/common"
import {
  ApiBody,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiSecurity,
  ApiTags,
} from "@nestjs/swagger"
import { NotificationListDto } from "./dto/list-notifications.dto"
import { NotificationsRepository } from "./notifications.repository"
import type { ApplicationRequest } from "../../common/guards/application.guard"
import { CreateNotificationDto } from "./dto/notification.dto"
import { NotificationsService } from "./notifications.service"
import { notification_status_response } from "./dto/notification-response.schema"

/**
 * Application-facing routes for submitting and inspecting notifications.
 */
@ApiTags("Notifications")
@ApiSecurity("application-key")
@ApiResponse({
  status: 401,
  description: "Missing, invalid or revoked application key",
})
@ApiResponse({ status: 429, description: "Application rate limit exceeded" })
@Controller("notifications")
export class NotificationsController {
  constructor(
    private readonly service: NotificationsService,
    private readonly store: NotificationsRepository,
  ) {}
  @Post("send")
  @HttpCode(202)
  @ApiOperation({
    summary: "Send a notification",
    description:
      "The application supplies the destination and owns recipient consent/preferences. The template and provider configuration are pinned at acceptance. A repeated request_id for the same application/channel and payload returns the existing notification.",
  })
  @ApiBody({ type: CreateNotificationDto })
  @ApiResponse({
    status: 202,
    description:
      "Durably accepted for asynchronous delivery; not proof of provider acceptance",
    schema: notification_status_response,
  })
  @ApiResponse({ status: 400, description: "Invalid destination or payload" })
  @ApiResponse({
    status: 404,
    description: "Template not found in this application/channel",
  })
  @ApiResponse({
    status: 409,
    description: "request_id was used with different data",
  })
  @ApiResponse({
    status: 422,
    description: "Application provider configuration is missing",
  })
  send(
    @Body() body: CreateNotificationDto,
    @Req() request: ApplicationRequest,
  ) {
    return this.service.handle_notification(request.application, body)
  }
  @Get()
  @ApiOperation({
    summary: "List your application's notifications",
    description:
      "Paginated metadata only; recipients and credentials are excluded.",
  })
  async list(
    @Req() request: ApplicationRequest,
    @Query() query: NotificationListDto,
  ) {
    return {
      success: true,
      data: await this.store.notification_page(
        request.application.id,
        query.limit,
        query.offset,
        query.status,
        query.notification_type,
      ),
    }
  }
  @Get(":notification_id")
  @ApiOperation({
    summary: "Get notification status",
    description:
      "Only the application that submitted the notification can access its status. sent means provider acceptance, not confirmed arrival or display.",
  })
  @ApiParam({ name: "notification_id", format: "uuid" })
  @ApiResponse({
    status: 200,
    description: "Notification status",
    schema: notification_status_response,
  })
  @ApiResponse({ status: 404, description: "Notification not found" })
  get(
    @Param("notification_id", new ParseUUIDPipe()) id: string,
    @Req() request: ApplicationRequest,
  ) {
    return this.service.get_status(id, request.application.id)
  }
}
