import { RedisService } from "../../infrastructure/redis/redis.provider"
import { Controller, Get } from "@nestjs/common"
import { ApiSecurity, ApiTags } from "@nestjs/swagger"

/**
 * Reports the health of the unified Swagger gateway.
 */
@ApiTags("Documentation")
@ApiSecurity("application-key")
@Controller("swagger")
export class SwaggerController {
  constructor(private readonly cache: RedisService) {}

  @Get("health")
  async health() {
    const cached = await this.cache.get("swagger:merged-spec:v4")
    return {
      success: true,
      message: "Swagger Gateway is up and running",
      data: { cached: !!cached },
    }
  }
}
