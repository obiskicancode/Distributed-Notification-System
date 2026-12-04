import { RedisService } from "../providers/redis.provider"
import { Controller, Get } from "@nestjs/common"

@Controller("swagger")
export class SwaggerController {
  constructor(private readonly cache: RedisService) {}

  @Get("health")
  async health() {
    const cached = await this.cache.get("swagger:merged-spec")
    return {
      success: true,
      message: "Swagger Gateway is up and running",
      data: { cached: !!cached },
    }
  }
}
