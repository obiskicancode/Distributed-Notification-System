import { Injectable, BadRequestException } from "@nestjs/common"
import type { ConfigurationKind } from "@dns/contracts"
import { validate_configuration } from "./provider-configurations.validation"
import { WebhookConfigurationDto } from "./dto/provider-configuration.dto"
import { ProviderConfigurationsRepository } from "./provider-configurations.repository"
@Injectable()
export class ProviderConfigurationsService {
  constructor(private readonly store: ProviderConfigurationsRepository) {}

  /**
   * Validates, encrypts, and stores a configuration, returning a generated
   * webhook signing secret only when one was created.
   */
  async save(application_id: string, kind: ConfigurationKind, body: unknown) {
    let configuration: Record<string, unknown>
    try {
      configuration = await validate_configuration(kind, body)
    } catch (error) {
      throw new BadRequestException(
        error instanceof Error
          ? error.message
          : "Invalid provider configuration",
      )
    }
    const saved = await this.store.configure(
      application_id,
      kind,
      configuration,
    )
    return {
      success: true,
      data: {
        ...saved,
        ...(kind === "webhook" && !(body as WebhookConfigurationDto).secret
          ? { signing_secret: configuration.secret }
          : {}),
      },
    }
  }
  configurations(id: string) {
    return this.store.configurations(id)
  }
  configuration_summary(id: string, kind: ConfigurationKind) {
    return this.store.configuration_summary(id, kind)
  }
  remove_configuration(id: string, kind: ConfigurationKind) {
    return this.store.remove_configuration(id, kind)
  }
}
