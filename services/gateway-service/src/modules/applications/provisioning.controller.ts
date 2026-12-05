import {
  Controller,
  Body,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from "@nestjs/common"
import { ApiTags, ApiOperation, ApiResponse } from "@nestjs/swagger"
import { ApplicationsService } from "./applications.service"

import { ProvisioningOnly } from "../../common/decorators/access.decorator"
import {
  RegisterApplicationDto,
  OperatorUpdateApplicationDto,
} from "./dto/application.dto"

import { PaginationDto } from "../../common/dto/pagination.dto"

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
@ApiTags("Applications")
@ApiResponse({ status: 400, description: "Invalid request" })
@ApiResponse({ status: 429, description: "Rate limit exceeded" })
@Controller("applications")
export class ProvisioningController {
  constructor(private readonly store: ApplicationsService) {}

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
}
