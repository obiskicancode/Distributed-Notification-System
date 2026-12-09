import { config } from "@dns/runtime/config"
import { ApplicationTemplates1760000000000 } from "./migrations/1760000000000-application-templates.js"
import "reflect-metadata"
import { DataSource } from "typeorm"
import { Template } from "../../modules/templates/template.entity.js"

/**
 * TypeORM data source for the template service.
 */
export const TemplateDataSource = new DataSource({
  type: "postgres",
  uuidExtension: "pgcrypto",
  installExtensions: false,
  url: config.TEMPLATE_SERVICE_DB,
  logging: false,
  synchronize: false,
  entities: [Template],
  migrations: [ApplicationTemplates1760000000000],
  migrationsRun: true,
  subscribers: [],
})
