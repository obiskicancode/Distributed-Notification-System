import { RedisService } from "../providers/redis.provider"
import { Controller, Get } from "@nestjs/common"
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger"

@ApiTags("Documentation")
@ApiBearerAuth("JWT-auth")
@Controller("swagger")
export class SwaggerController {
  constructor(private readonly cache: RedisService) {}

  @Get("health")
  async health() {
    const cached = await this.cache.get("swagger:merged-spec:v2")
    return {
      success: true,
      message: "Swagger Gateway is up and running",
      data: { cached: !!cached },
    }
  }
}
