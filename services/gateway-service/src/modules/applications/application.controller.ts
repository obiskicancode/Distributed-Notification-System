import { validate_configuration } from "@dns/shared/application/configuration"
import type { ConfigurationKind } from "@dns/shared/application/contracts"
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
} from "@nestjs/common"
import {
  ApiBody,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from "@nestjs/swagger"
import { ManagementOnly, ProvisioningOnly } from "./access.decorator"
import {
  EmailConfigurationDto,
  IssueKeyDto,
  OperatorUpdateApplicationDto,
  PaginationDto,
  PushConfigurationDto,
  RegisterApplicationDto,
  UpdateApplicationDto,
  WebhookConfigurationDto,
} from "./application.dto"
import type { ApplicationRequest } from "./application.guard"
import { ApplicationStore } from "./application.service"

/**
 * Configuration kinds accepted by the parameter parser.
 */
enum Kind {
  EMAIL = "email",
  PUSH = "push",
  WEBHOOK = "webhook",
}

const applicationEnvelope = {
  type: "object" as const,
  properties: {
    success: { type: "boolean" },
    data: {
      type: "object",
      properties: {
        id: { type: "string", format: "uuid" },
        name: { type: "string" },
        enabled: { type: "boolean" },
        rate_limit: { type: "integer" },
      },
    },
  },
}

const keySchema = {
  type: "object" as const,
  properties: {
    key_id: { type: "string", format: "uuid" },
    api_key: {
      type: "string",
      description: "Returned only once; store securely",
    },
    role: { type: "string", enum: ["management", "delivery"] },
  },
}

/**
 * Operator and application self-service routes for provisioning, keys, and
 * provider configuration.
 */
@ApiTags("Applications")
@ApiResponse({ status: 400, description: "Invalid request" })
@ApiResponse({ status: 429, description: "Rate limit exceeded" })
@Controller("applications")
export class ApplicationController {
  constructor(private readonly store: ApplicationStore) {}
  @Post()
  @ProvisioningOnly()
  @ApiOperation({
    summary: "Register an application",
    description:
      "Use the operator's provisioning token. Atomically creates the application and its initial management key. Save the returned API key; it cannot be retrieved later.",
  })
  @ApiResponse({
    status: 201,
    description: "Application and initial management key created",
    schema: {
      type: "object",
      properties: {
        success: { type: "boolean" },
        data: {
          type: "object",
          properties: {
            application: applicationEnvelope.properties.data,
            key: keySchema,
          },
        },
      },
    },
  })
  async register(@Body() body: RegisterApplicationDto) {
    return {
      success: true,
      data: await this.store.register_application(body.name, body.rate_limit),
    }
  }

  @Get("me")
  @ManagementOnly()
  @ApiOperation({ summary: "Get your application's settings" })
  @ApiResponse({ status: 200, schema: applicationEnvelope })
  async me(@Req() request: ApplicationRequest) {
    return {
      success: true,
      data: await this.store.application_details(request.application.id),
    }
  }

  @Patch("me")
  @ManagementOnly()
  @ApiOperation({
    summary: "Update your application's name",
    description: "Rate limits and enablement are operator-controlled.",
  })
  async updateMe(
    @Req() request: ApplicationRequest,
    @Body() body: UpdateApplicationDto,
  ) {
    return {
      success: true,
      data: await this.store.update_application(request.application.id, body),
    }
  }

  @Delete("me")
  @ManagementOnly()
  @HttpCode(204)
  @ApiOperation({
    summary: "Disable your application",
    description:
      "All of its keys stop authenticating. Accepted jobs continue. An operator can re-enable the application using the provisioning token.",
  })
  async disableMe(@Req() request: ApplicationRequest) {
    await this.store.set_enabled(request.application.id, false)
  }

  @Get("me/keys")
  @ManagementOnly()
  @ApiOperation({
    summary: "List key metadata",
    description:
      "Returns IDs, roles, creation and revocation times. Never returns key secrets or hashes.",
  })
  async keys(
    @Req() request: ApplicationRequest,
    @Query() query: PaginationDto,
  ) {
    return {
      success: true,
      data: await this.store.keys(
        request.application.id,
        query.limit,
        query.offset,
      ),
    }
  }

  @Post("me/keys")
  @ManagementOnly()
  @ApiOperation({
    summary: "Issue a delivery or management key",
    description:
      "Rotate by creating a replacement, updating the caller, then deleting the old key.",
  })
  @ApiResponse({
    status: 201,
    schema: {
      type: "object",
      properties: { success: { type: "boolean" }, data: keySchema },
    },
  })
  async key(@Req() request: ApplicationRequest, @Body() body: IssueKeyDto) {
    return {
      success: true,
      data: await this.store.issue_key(request.application.id, body.role),
    }
  }

  @Delete("me/keys/:key_id")
  @ManagementOnly()
  @HttpCode(204)
  @ApiOperation({ summary: "Revoke one of your application's keys" })
  async revoke(
    @Req() request: ApplicationRequest,
    @Param("key_id", new ParseUUIDPipe()) id: string,
  ) {
    await this.store.revoke_application_key(request.application.id, id)
  }

  @Get("me/configurations")
  @ManagementOnly()
  @ApiOperation({
    summary: "List active provider and webhook configuration metadata",
  })
  async configurations(@Req() request: ApplicationRequest) {
    return {
      success: true,
      data: await this.store.configurations(request.application.id),
    }
  }

  @Get("me/configurations/:kind")
  @ManagementOnly()
  @ApiParam({ name: "kind", enum: Kind })
  @ApiOperation({
    summary: "Inspect a configuration without its secrets",
    description:
      "Returns host/sender, Firebase project details, or webhook URL. Passwords, private keys and signing secrets are never returned.",
  })
  async configuration(
    @Req() request: ApplicationRequest,
    @Param("kind", new ParseEnumPipe(Kind)) kind: Kind,
  ) {
    return {
      success: true,
      data: await this.store.configuration_summary(
        request.application.id,
        kind,
      ),
    }
  }

  @Put("me/configurations/email")
  @ManagementOnly()
  @ApiOperation({
    summary: "Configure application SMTP",
    description:
      "Creates a configuration version. Already accepted jobs retain their pinned version.",
  })
  @ApiBody({ type: EmailConfigurationDto })
  email(
    @Req() request: ApplicationRequest,
    @Body() body: EmailConfigurationDto,
  ) {
    return this.save(request, "email", body)
  }

  @Put("me/configurations/push")
  @ManagementOnly()
  @ApiOperation({ summary: "Configure application Firebase credentials" })
  @ApiBody({ type: PushConfigurationDto })
  push(@Req() request: ApplicationRequest, @Body() body: PushConfigurationDto) {
    return this.save(request, "push", body)
  }

  @ApiResponse({
    status: 200,
    description:
      "Configuration saved; signing_secret is returned only when generated",
    schema: {
      type: "object",
      properties: {
        success: { type: "boolean" },
        data: {
          type: "object",
          properties: {
            config_id: { type: "string", format: "uuid" },
            kind: { type: "string", enum: ["webhook"] },
            signing_secret: { type: "string", readOnly: true },
          },
        },
      },
    },
  })
  @Put("me/configurations/webhook")
  @ManagementOnly()
  @ApiOperation({
    summary: "Configure result webhooks",
    description:
      "Omitting secret generates a new signing secret returned once. Keep previous signing secrets while already queued events drain. Uses HTTPS/public destinations in production.",
  })
  @ApiBody({ type: WebhookConfigurationDto })
  webhook(
    @Req() request: ApplicationRequest,
    @Body() body: WebhookConfigurationDto,
  ) {
    return this.save(request, "webhook", body)
  }

  @Delete("me/configurations/:kind")
  @ManagementOnly()
  @HttpCode(204)
  @ApiParam({ name: "kind", enum: Kind })
  @ApiOperation({
    summary: "Deactivate a configuration",
    description:
      "Prevents new jobs/events selecting this configuration. Accepted jobs and queued webhooks retain access to their pinned versions.",
  })
  async removeConfiguration(
    @Req() request: ApplicationRequest,
    @Param("kind", new ParseEnumPipe(Kind)) kind: Kind,
  ) {
    await this.store.remove_configuration(request.application.id, kind)
  }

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

  @Get()
  @ProvisioningOnly()
  @ApiOperation({ summary: "Operator: list applications" })
  async list(@Query() query: PaginationDto) {
    return {
      success: true,
      data: await this.store.application_page(query.limit, query.offset),
    }
  }

  @Get(":application_id")
  @ProvisioningOnly()
  @ApiOperation({
    summary:
      "Operator: inspect an application, including disabled applications",
  })
  async get(@Param("application_id", new ParseUUIDPipe()) id: string) {
    return { success: true, data: await this.store.application_details(id) }
  }

  @Patch(":application_id")
  @ProvisioningOnly()
  @ApiOperation({
    summary: "Operator: update application name, quota or enablement",
  })
  async update(
    @Param("application_id", new ParseUUIDPipe()) id: string,
    @Body() body: OperatorUpdateApplicationDto,
  ) {
    return {
      success: true,
      data: await this.store.update_application(id, body),
    }
  }

  @Post(":application_id/keys")
  @ProvisioningOnly()
  @ApiOperation({
    summary: "Operator: issue a replacement key",
    description:
      "Recovery path when an application's management key is lost or revoked. Re-enable disabled applications before issuing keys.",
  })
  @ApiResponse({
    status: 201,
    schema: {
      type: "object",
      properties: { success: { type: "boolean" }, data: keySchema },
    },
  })
  async recover(
    @Param("application_id", new ParseUUIDPipe()) id: string,
    @Body() body: IssueKeyDto,
  ) {
    return {
      success: true,
      data: await this.store.issue_key(id, body.role ?? "management"),
    }
  }

  /**
   * Validates, encrypts, and stores a configuration, returning a generated
   * webhook signing secret only when one was created.
   */
  private async save(
    request: ApplicationRequest,
    kind: ConfigurationKind,
    body: unknown,
  ) {
    let configuration: Record<string, unknown>
    try {
      configuration = await validate_configuration(kind, body)
    } catch (error) {
      throw new BadRequestException(
        error instanceof Error
          ? error.message
          : "Invalid provider configuration",
      )
    }
    const saved = await this.store.configure(
      request.application.id,
      kind,
      configuration,
    )
    return {
      success: true,
      data: {
        ...saved,
        ...(kind === "webhook" && !(body as WebhookConfigurationDto).secret
          ? { signing_secret: configuration.secret }
          : {}),
      },
    }
  }
}
