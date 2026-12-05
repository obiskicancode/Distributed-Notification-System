import { Get, Param, ParseUUIDPipe, Controller } from "@nestjs/common"

import { ProviderConfigurationsRepository } from "./provider-configurations.repository"
import { StoreError } from "../../common/errors/store-error"
import { ConfigurationKind } from "@dns/contracts"

import { ApiExcludeController } from "@nestjs/swagger"
import { InternalOnly } from "../../common/decorators/internal.decorator"
@ApiExcludeController()
@InternalOnly()
@Controller("internal")
export class ProviderConfigurationsInternalController {
  constructor(private readonly store: ProviderConfigurationsRepository) {}

  @Get("applications/:application_id/configurations/:kind/:id")
  configuration(
    @Param("id", new ParseUUIDPipe()) id: string,
    @Param("application_id", new ParseUUIDPipe()) app: string,
    @Param("kind") kind: string,
  ) {
    if (!["email", "push", "webhook"].includes(kind))
      throw new StoreError(400, "Invalid configuration kind")
    return this.store.configuration(id, app, kind as ConfigurationKind)
  }
}
