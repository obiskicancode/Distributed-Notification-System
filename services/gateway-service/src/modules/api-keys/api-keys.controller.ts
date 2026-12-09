import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from "@nestjs/common"
import { ApiOperation, ApiResponse, ApiTags } from "@nestjs/swagger"
import { ApiKeysRepository } from "./api-keys.repository"

import {
  ManagementOnly,
  OperatorOnly,
} from "../../common/decorators/access.decorator"
import {
  key_actor,
  type ApplicationRequest,
  type OperatorRequest,
} from "../../common/guards/application.guard"

import { PaginationDto } from "../../common/dto/pagination.dto"
import { IssueKeyDto, RotateKeyDto } from "./dto/key.dto"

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
      "Keys expire in 30 days by default (maximum 90). For deployment overlap, create a second key, switch callers, then revoke the old key. For immediate replacement use the rotate endpoint.",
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
      data: await this.store.issue_key(
        request.application.id,
        body.role,
        key_actor(request),
        body.expires_in_days,
      ),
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
    await this.store.revoke_application_key(
      request.application.id,
      id,
      key_actor(request),
    )
  }

  @Post("me/keys/:key_id/rotate")
  @ManagementOnly()
  @ApiOperation({
    summary: "Rotate a management or delivery key",
    description:
      "Atomically issues a replacement with the same role and immediately revokes the old key. New keys expire in 30 days by default (maximum 90).",
  })
  async rotate(
    @Req() request: ApplicationRequest,
    @Param("key_id", new ParseUUIDPipe()) id: string,
    @Body() body: RotateKeyDto,
  ) {
    return {
      success: true,
      data: await this.store.rotate_key(
        request.application.id,
        id,
        key_actor(request),
        body.expires_in_days,
      ),
    }
  }
  @Get("me/audit-events")
  @ManagementOnly()
  @ApiOperation({ summary: "Read your application's credential audit trail" })
  async audit(
    @Req() request: ApplicationRequest,
    @Query() query: PaginationDto,
  ) {
    return {
      success: true,
      data: await this.store.audit_page(
        request.application.id,
        query.limit,
        query.offset,
      ),
    }
  }
  @Get("audit-events")
  @OperatorOnly()
  @ApiOperation({ summary: "Operator: read the global credential audit trail" })
  async globalAudit(@Query() query: PaginationDto) {
    return {
      success: true,
      data: await this.store.audit_page(null, query.limit, query.offset),
    }
  }
  @Get(":application_id/audit-events")
  @OperatorOnly()
  @ApiOperation({
    summary: "Operator: read an application's credential audit trail",
  })
  async operatorAudit(
    @Param("application_id", new ParseUUIDPipe()) id: string,
    @Query() query: PaginationDto,
  ) {
    return {
      success: true,
      data: await this.store.audit_page(id, query.limit, query.offset),
    }
  }
  @Delete(":application_id/keys")
  @OperatorOnly()
  @HttpCode(204)
  @ApiOperation({
    summary: "Operator: revoke all application keys",
    description:
      "Use for compromise recovery, including keys created by an attacker. Recover with a new proof-bound activation.",
  })
  async revokeAll(
    @Param("application_id", new ParseUUIDPipe()) id: string,
    @Req() request: OperatorRequest,
  ) {
    await this.store.revoke_all_keys(id, request.operator)
  }
}
