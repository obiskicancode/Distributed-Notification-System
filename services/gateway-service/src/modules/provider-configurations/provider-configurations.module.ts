import { Module } from "@nestjs/common"
import { ProviderConfigurationsController } from "./provider-configurations.controller"
import { ProviderConfigurationsInternalController } from "./internal.controller"
import { ProviderConfigurationsRepository } from "./provider-configurations.repository"
import { ProviderConfigurationsService } from "./provider-configurations.service"
@Module({
  imports: [],
  controllers: [
    ProviderConfigurationsController,
    ProviderConfigurationsInternalController,
  ],
  providers: [ProviderConfigurationsRepository, ProviderConfigurationsService],
  exports: [ProviderConfigurationsRepository],
})
export class ProviderConfigurationsModule {}
