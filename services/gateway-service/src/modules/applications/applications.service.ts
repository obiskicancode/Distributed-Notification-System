import { Injectable } from "@nestjs/common"
import { randomUUID } from "node:crypto"
import { StoreError } from "../../common/errors/store-error"
import { Database } from "../../infrastructure/database/database"
import { ApplicationsRepository } from "./applications.repository"
import { ApiKeysRepository } from "../api-keys/api-keys.repository"
@Injectable()
export class ApplicationsService {
  constructor(
    private readonly database: Database,
    private readonly repository: ApplicationsRepository,
    private readonly keys: ApiKeysRepository,
  ) {}

  /**
   * Atomically creates an application and its initial management key.
   */
  async register_application(name: string, rate_limit = 100) {
    if (
      !name.trim() ||
      name.length > 150 ||
      !Number.isInteger(rate_limit) ||
      rate_limit < 1 ||
      rate_limit > 100000
    )
      throw new StoreError(400, "Invalid application name or rate limit")
    return this.database.transaction(async c => {
      const application = { id: randomUUID(), name, rate_limit }
      await c.query(
        "INSERT INTO applications (id,name,rate_limit) VALUES ($1,$2,$3)",
        [application.id, name, rate_limit],
      )
      const key = await this.keys.insert_key(c, application.id, "management")
      return { application, key }
    })
  }
  application_details(id: string) {
    return this.repository.application_details(id)
  }
  application_page(limit: number, offset: number) {
    return this.repository.application_page(limit, offset)
  }
  update_application(
    id: string,
    changes: { name?: string; rate_limit?: number; enabled?: boolean },
  ) {
    return this.repository.update_application(id, changes)
  }
  set_enabled(id: string, enabled: boolean) {
    return this.repository.set_enabled(id, enabled)
  }
}
