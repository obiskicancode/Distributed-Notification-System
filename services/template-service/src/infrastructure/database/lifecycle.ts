import * as SYSTEM_MESSAGES from "@dns/runtime/http/constants/system-message"
import logger from "@dns/runtime/logging/logger"
import { TemplateDataSource } from "./datasource.js"

/**
 * Initializes the template data source if it is not already connected.
 */
export const db_init = async () => {
  try {
    if (!TemplateDataSource.isInitialized) {
      await TemplateDataSource.initialize()

      logger.info(SYSTEM_MESSAGES.DATABASE_INITIALIZED)
    }
  } catch (error) {
    logger.error(SYSTEM_MESSAGES.DATABASE_INITIALIZATION_ERROR)
    throw error
  }
}

/**
 * Closes the template data source if it is connected.
 */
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
