import { Module } from "@nestjs/common"
import { ApiKeysModule } from "../api-keys/api-keys.module"
import { ApplicationsController } from "./applications.controller"
import { ProvisioningController } from "./provisioning.controller"
import { ApplicationsRepository } from "./applications.repository"
import { ApplicationsService } from "./applications.service"
@Module({
  imports: [ApiKeysModule],
  controllers: [ApplicationsController, ProvisioningController],
  providers: [ApplicationsRepository, ApplicationsService],
  exports: [],
})
export class ApplicationsModule {}
