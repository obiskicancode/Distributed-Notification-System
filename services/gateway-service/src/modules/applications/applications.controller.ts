import {
  Controller,
  Body,
  Delete,
  Get,
  HttpCode,
  Patch,
  Req,
} from "@nestjs/common"
import { ApiTags, ApiOperation, ApiResponse } from "@nestjs/swagger"
import { ApplicationsService } from "./applications.service"

import type { ApplicationRequest } from "../../common/guards/application.guard"
import { ManagementOnly } from "../../common/decorators/access.decorator"
import { UpdateApplicationDto } from "./dto/application.dto"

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
@ApiTags("Applications")
@ApiResponse({ status: 400, description: "Invalid request" })
@ApiResponse({ status: 429, description: "Rate limit exceeded" })
@Controller("applications")
export class ApplicationsController {
  constructor(private readonly store: ApplicationsService) {}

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
      "All of its keys stop authenticating. Accepted jobs continue. An operator can re-enable the application using a signed operator request.",
  })
  async disableMe(@Req() request: ApplicationRequest) {
    await this.store.set_enabled(request.application.id, false)
  }
}
