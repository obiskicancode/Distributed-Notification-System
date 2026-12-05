import { Global, Module } from "@nestjs/common"
import { ApplicationController } from "./application.controller"
import { ApplicationStore } from "./application.service"
/**
 * Global module exposing the application store and management routes.
 */
@Global()
@Module({
  controllers: [ApplicationController],
  providers: [ApplicationStore],
  exports: [ApplicationStore],
})
export class ApplicationsModule {}
