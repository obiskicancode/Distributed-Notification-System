import { HttpModule } from "@nestjs/axios"
import { Module } from "@nestjs/common"
import { SwaggerController } from "./documentation.controller"
import { SwaggerGateway } from "./documentation.service"

/**
 * Module providing the unified Swagger gateway document and health route.
 */
@Module({
  imports: [HttpModule],
  providers: [SwaggerGateway],
  controllers: [SwaggerController],
  exports: [SwaggerGateway],
})
export class SwaggerModule {}
