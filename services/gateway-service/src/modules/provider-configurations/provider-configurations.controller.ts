import {
  Controller,
  Body,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseEnumPipe,
  Put,
  Req,
} from "@nestjs/common"
import {
  ApiTags,
  ApiBody,
  ApiOperation,
  ApiParam,
  ApiResponse,
} from "@nestjs/swagger"
import { ProviderConfigurationsService } from "./provider-configurations.service"

import type { ApplicationRequest } from "../../common/guards/application.guard"
import { ManagementOnly } from "../../common/decorators/access.decorator"
import {
  EmailConfigurationDto,
  PushConfigurationDto,
  WebhookConfigurationDto,
} from "./dto/provider-configuration.dto"

/**
 * Configuration kinds accepted by the parameter parser.
 */
enum Kind {
  EMAIL = "email",
  PUSH = "push",
  WEBHOOK = "webhook",
}
@ApiTags("Provider Configurations")
@ApiResponse({ status: 400, description: "Invalid request" })
@ApiResponse({ status: 429, description: "Rate limit exceeded" })
@Controller("applications")
export class ProviderConfigurationsController {
  constructor(private readonly store: ProviderConfigurationsService) {}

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
    return this.store.save(request.application.id, "email", body)
  }

  @Put("me/configurations/push")
  @ManagementOnly()
  @ApiOperation({ summary: "Configure application Firebase credentials" })
  @ApiBody({ type: PushConfigurationDto })
  push(@Req() request: ApplicationRequest, @Body() body: PushConfigurationDto) {
    return this.store.save(request.application.id, "push", body)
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
    return this.store.save(request.application.id, "webhook", body)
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
}
