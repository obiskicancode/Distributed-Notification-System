import {
  Controller,
  Body,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from "@nestjs/common"
import { ApiTags, ApiOperation, ApiResponse } from "@nestjs/swagger"
import { ApiKeysRepository } from "./api-keys.repository"

import type { ApplicationRequest } from "../../common/guards/application.guard"
import {
  ManagementOnly,
  ProvisioningOnly,
} from "../../common/decorators/access.decorator"

import { IssueKeyDto } from "./dto/key.dto"
import { PaginationDto } from "../../common/dto/pagination.dto"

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
@ApiTags("API Keys")
@ApiResponse({ status: 400, description: "Invalid request" })
@ApiResponse({ status: 429, description: "Rate limit exceeded" })
@Controller("applications")
export class ApiKeysController {
  constructor(private readonly store: ApiKeysRepository) {}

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
}
