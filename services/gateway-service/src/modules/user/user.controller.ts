import { config } from "@dns/shared/config/index"
import { All, Controller, Req, Res } from "@nestjs/common"
import { ApiBearerAuth, ApiExcludeEndpoint, ApiTags } from "@nestjs/swagger"
import { FastifyReply, FastifyRequest } from "fastify"

import discover_service from "@dns/shared/utils/discover_service"
import { RedisService } from "../../providers/redis.provider"
import { Fetch } from "../../common/fetch"

interface AuthenticatedRequest extends FastifyRequest {
  user: { id: string }
}

@ApiTags("Users")
@ApiBearerAuth("JWT-auth")
@Controller()
export class UserController {
  constructor(private readonly cache: RedisService) {}

  @ApiExcludeEndpoint()
  @All("users*")
  async userRoutes(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const service = await discover_service(config.USER_SERVICE)
    const fetch_service = new Fetch(service, request, true)
    const data = await fetch_service.fetch_service(config.USER_SERVICE, reply)

    if (request.method !== "GET")
      await this.cache.del(`user:${request.user.id}`)

    return data
  }
}
