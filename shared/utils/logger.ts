import pino from "pino"
import pretty from "pino-pretty"

/**
 * Shared Pino logger used by every service.
 */
const logger = pino(
  pretty({
    messageFormat: "{msg}",
    colorize: true,
    ignore: "pid,hostname,time",
  }),
)

export default logger
