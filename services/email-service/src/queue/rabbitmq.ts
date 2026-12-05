import type {
  DeliveryResult,
  DeliveryTask,
} from "@dns/shared/application/contracts"
import { consume_notifications } from "@dns/shared/utils/notification-consumer"
import { close_rabbitmq_connection } from "@dns/shared/utils/rabbitmq"
/**
 * Closes the email worker's RabbitMQ connection.
 */
export const close_connection = close_rabbitmq_connection

/**
 * Starts consuming email delivery messages.
 *
 * @param callback - Email provider submission function.
 */
export const consume_queue = (
  callback: (
    task: DeliveryTask,
  ) => Promise<Omit<DeliveryResult, "delivery_id" | "attempt_id">>,
) => consume_notifications("email", callback)
