import {
  Controller,
  Body,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from "@nestjs/common"
import { ApiTags, ApiOperation } from "@nestjs/swagger"
import { ApplicationsService } from "./applications.service"
import {
  OperatorOnly,
  ActivationOnly,
} from "../../common/decorators/access.decorator"
import {
  RegisterApplicationDto,
  OperatorUpdateApplicationDto,
  ActivationPublicKeysDto,
  ActivateApplicationDto,
} from "./dto/application.dto"
import { PaginationDto } from "../../common/dto/pagination.dto"
import type { OperatorRequest } from "../../common/guards/application.guard"

@ApiTags("Applications")
@Controller("applications")
export class ProvisioningController {
  constructor(private readonly store: ApplicationsService) {}
  @Post()
  @OperatorOnly()
  @ApiOperation({
    summary: "Operator: register a pending application",
    description:
      "Bind client Ed25519 and X25519 public keys. Returns a single-use activation token, not an API key.",
  })
  async register(
    @Body() body: RegisterApplicationDto,
    @Req() request: OperatorRequest,
  ) {
    return {
      success: true,
      data: await this.store.register_application(
        body.name,
        body.rate_limit,
        body,
        request.operator,
      ),
    }
  }
  @Post(":application_id/activate")
  @ActivationOnly()
  @ApiOperation({
    summary: "Redeem an activation with client proof",
    description:
      "The issued management key is encrypted to the pre-registered X25519 public key. The activation token expires and can succeed only once.",
  })
  async activate(
    @Param("application_id", new ParseUUIDPipe()) id: string,
    @Body() body: ActivateApplicationDto,
    @Req() request: OperatorRequest,
  ) {
    return {
      success: true,
      data: await this.store.activate_application(
        id,
        body.activation_token,
        body.signature,
        { request_id: request.id, ip: request.ip },
      ),
    }
  }
  @Post(":application_id/activations")
  @OperatorOnly()
  @ApiOperation({
    summary: "Operator: reissue activation or recover management access",
    description:
      "Revokes outstanding unused activations for this application. No plaintext management key is returned.",
  })
  async issue(
    @Param("application_id", new ParseUUIDPipe()) id: string,
    @Body() body: ActivationPublicKeysDto,
    @Req() request: OperatorRequest,
  ) {
    return {
      success: true,
      data: await this.store.issue_activation(id, body, request.operator),
    }
  }
  @Delete(":application_id/activations/:activation_id")
  @OperatorOnly()
  @HttpCode(204)
  @ApiOperation({ summary: "Operator: revoke an unused activation" })
  async revoke(
    @Param("application_id", new ParseUUIDPipe()) id: string,
    @Param("activation_id", new ParseUUIDPipe()) activation_id: string,
    @Req() request: OperatorRequest,
  ) {
    await this.store.revoke_activation(id, activation_id, request.operator)
  }
  @Get()
  @OperatorOnly()
  @ApiOperation({ summary: "Operator: list applications" })
  async list(@Query() query: PaginationDto) {
    return {
      success: true,
      data: await this.store.application_page(query.limit, query.offset),
    }
  }
  @Get(":application_id")
  @OperatorOnly()
  @ApiOperation({ summary: "Operator: inspect application" })
  async get(@Param("application_id", new ParseUUIDPipe()) id: string) {
    return { success: true, data: await this.store.application_details(id) }
  }
  @Patch(":application_id")
  @OperatorOnly()
  @ApiOperation({ summary: "Operator: update quota or enablement" })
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
