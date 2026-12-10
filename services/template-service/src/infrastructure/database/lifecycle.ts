import { config } from "@dns/runtime/config"
import * as SYSTEM_MESSAGES from "@dns/runtime/http/constants/system-message"
import logger from "@dns/runtime/logging/logger"
import { TemplateDataSource } from "./datasource.js"

export const db_init = async (migrate_on_init = config.MIGRATE_ON_STARTUP) => {
  try {
    if (!TemplateDataSource.isInitialized) {
      await TemplateDataSource.initialize()
      if (migrate_on_init) await TemplateDataSource.runMigrations()

      logger.info(SYSTEM_MESSAGES.DATABASE_INITIALIZED)
    }
  } catch (error) {
    logger.error(SYSTEM_MESSAGES.DATABASE_INITIALIZATION_ERROR)
    throw error
  }
}

export const db_destroy = async () => {
  try {
    if (TemplateDataSource.isInitialized) {
      await TemplateDataSource.destroy()
      logger.info(SYSTEM_MESSAGES.DATABASE_CONNECTION_CLOSED)
    }
  } catch {
    logger.error(SYSTEM_MESSAGES.DATABASE_CONNECTION_CLOSE_ERROR)
  }
}
