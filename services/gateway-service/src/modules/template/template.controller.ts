import { config } from "@dns/shared/config/index"
import discover_service from "@dns/shared/utils/discover_service"
import { All, Controller, Req, Res } from "@nestjs/common"
import { ApiBearerAuth, ApiExcludeEndpoint, ApiTags } from "@nestjs/swagger"
import { FastifyReply, FastifyRequest } from "fastify"

import { Fetch } from "../../common/fetch"

@ApiTags("Templates")
@ApiBearerAuth("JWT-auth")
@Controller()
export class TemplateController {
  @ApiExcludeEndpoint()
  @All("templates*")
  async templateRoutes(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const service = await discover_service(config.TEMPLATE_SERVICE)
    const fetch_service = new Fetch(service, request, true)
    const data = await fetch_service.fetch_service(
      config.TEMPLATE_SERVICE,
      reply,
    )

    return data
  }
}
