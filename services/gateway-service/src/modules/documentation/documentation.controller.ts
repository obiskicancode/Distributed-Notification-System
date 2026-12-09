import { RedisService } from "../../infrastructure/redis/redis.provider"
import { Controller, Get } from "@nestjs/common"
import { ApiOperation, ApiTags } from "@nestjs/swagger"
import { Public } from "../../common/decorators/public.decorator"
import { DOCUMENTATION_CACHE_KEY } from "./documentation.constants"

/**
 * Reports the health of the unified Swagger gateway.
 */
@ApiTags("Documentation")
@Controller("swagger")
export class SwaggerController {
  constructor(private readonly cache: RedisService) {}

  @Get("health")
  @Public()
  @ApiOperation({ summary: "Check documentation gateway health", security: [] })
  async health() {
    const cached = await this.cache.get(DOCUMENTATION_CACHE_KEY)
    return {
      success: true,
      message: "Swagger Gateway is up and running",
      data: { cached: !!cached },
    }
  }
}
