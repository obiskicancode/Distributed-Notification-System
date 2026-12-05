import type { DeliveryResult, DeliveryTask } from "@dns/contracts"
import { consume_notifications } from "@dns/runtime/messaging/delivery.consumer"
import { close_rabbitmq_connection } from "@dns/runtime/messaging/rabbitmq"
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
