import type { FastifyRequest } from "fastify"
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  Query,
  ParseEnumPipe,
  ForbiddenException,
} from "@nestjs/common"
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiQuery,
  ApiSecurity,
  ApiTags,
} from "@nestjs/swagger"
import { Throttle } from "@nestjs/throttler"
import { SENSITIVE_LIMIT } from "../../config/throttler.config"
import {
  AllowInternal,
  InternalOnly,
} from "../../decorators/isInternal.decorator"
import { UpdateNotificationStatusDto } from "./dto/notification-status.dto"
import { CreateNotificationDto, NotificationType } from "./dto/notification.dto"
import {
  notification_send_response,
  notification_status_response,
  notification_update_response,
} from "./dto/notification-response.schema"
import {
  NotificationResponse,
  NotificationsService,
} from "./notifications.service"

@ApiTags("Notifications")
@ApiResponse({ status: 401, description: "Missing or invalid authentication" })
@ApiResponse({ status: 429, description: "Too many requests" })
@Controller("notifications")
@AllowInternal()
export class NotificationsController {
  constructor(private readonly notificationService: NotificationsService) {}

  // Queue notifications
  @ApiOperation({
    summary: "Send notification",
    description:
      "Queue one email or push notification. Client user_id must match the access token. Repeated request IDs return the existing record for that user and type. If notifications are disabled, nothing is queued. Records expire after 24 hours.",
  })
  @ApiBearerAuth("JWT-auth")
  @ApiSecurity("internal-service")
  @ApiBody({ type: CreateNotificationDto })
  @ApiResponse({
    status: 202,
    description:
      "Queued, already processed, or disabled by user preferences; inspect message and data",
    schema: notification_send_response,
  })
  @ApiResponse({ status: 400, description: "Invalid notification data" })
  @ApiResponse({ status: 403, description: "Cannot send for another user" })
  @ApiResponse({
    status: 409,
    description: "Reservation changed; retry the request",
  })
  @ApiResponse({
    status: 503,
    description: "Queue publication failed; the request can be retried",
  })
  @ApiResponse({ status: 429, description: "Too many requests" })
  @Throttle({ default: SENSITIVE_LIMIT })
  @Post("/send")
  @HttpCode(HttpStatus.ACCEPTED)
  queueNotification(
    @Body() body: CreateNotificationDto,
    @Req() request: FastifyRequest & { user?: IUser },
  ) {
    if (request.user && request.user.id !== body.user_id)
      throw new ForbiddenException("Cannot send notifications for another user")
    return this.notificationService.handle_notification(body)
  }

  // Update notification status
  @ApiOperation({
    summary: "Update notification status",
    description:
      "Worker-only callback authenticated with x-internal-secret. Requires the delivery_id from the queued message. Unknown or stale delivery IDs return 404.",
  })
  @ApiSecurity("internal-service")
  @ApiParam({
    name: "notification_preference",
    description: "Notification type (email or push)",
    enum: NotificationType,
  })
  @ApiBody({ type: UpdateNotificationStatusDto })
  @ApiResponse({
    status: 201,
    description: "Status updated successfully",
    schema: notification_update_response,
  })
  @ApiResponse({
    status: 400,
    description: "Invalid notification type or status data",
  })
  @ApiResponse({ status: 404, description: "Notification not found" })
  @Throttle({ default: SENSITIVE_LIMIT })
  @InternalOnly()
  @Post("/:notification_preference/status")
  @HttpCode(HttpStatus.CREATED)
  updateStatus(
    @Param("notification_preference", new ParseEnumPipe(NotificationType))
    notification_preference: NotificationType,
    @Body() body: UpdateNotificationStatusDto,
  ): Promise<NotificationResponse> {
    return this.notificationService.update_status(notification_preference, body)
  }

  @ApiOperation({
    summary: "Get notification status",
    description:
      "Retrieve a notification scoped to the authenticated user and notification type. Internal callers must supply user_id. The worker delivery_id is never returned.",
  })
  @ApiBearerAuth("JWT-auth")
  @ApiSecurity("internal-service")
  @ApiQuery({
    name: "notification_type",
    required: false,
    enum: NotificationType,
    schema: { default: "email" },
  })
  @ApiQuery({
    name: "user_id",
    required: false,
    type: String,
    description:
      "Required for internal callers; ignored for bearer-token clients",
  })
  @ApiParam({
    name: "request_id",
    description: "Unique notification request ID",
  })
  @ApiResponse({
    status: 200,
    description: "Status retrieved successfully",
    schema: notification_status_response,
  })
  @ApiResponse({ status: 400, description: "Invalid notification type" })
  @ApiResponse({
    status: 403,
    description: "Internal caller did not supply user_id",
  })
  @ApiResponse({ status: 404, description: "Notification not found" })
  @Get("/:request_id")
  getStatus(
    @Param("request_id") request_id: string,
    @Req() request: FastifyRequest & { user?: IUser },
    @Query(
      "notification_type",
      new ParseEnumPipe(NotificationType, { optional: true }),
    )
    notification_type?: NotificationType,
    @Query("user_id") internal_user_id?: string,
  ): Promise<NotificationResponse> {
    const user_id = request.user?.id ?? internal_user_id
    if (!user_id) throw new ForbiddenException("A user ID is required")
    return this.notificationService.get_status(
      request_id,
      user_id,
      notification_type ?? NotificationType.EMAIL,
    )
  }
}
