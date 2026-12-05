import { ManagementWrites } from "../applications/access.decorator"
import { config } from "@dns/shared/config/index"
import discover_service from "@dns/shared/utils/discover_service"
import { All, Controller, Req, Res } from "@nestjs/common"
import { ApiSecurity, ApiExcludeEndpoint, ApiTags } from "@nestjs/swagger"
import { FastifyReply, FastifyRequest } from "fastify"

import { Fetch } from "../../common/fetch"

/**
 * Authenticated proxy for template-service routes.
 */
@ApiTags("Templates")
@ApiSecurity("application-key")
@ManagementWrites()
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
