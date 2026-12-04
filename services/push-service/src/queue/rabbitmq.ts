import { config } from "@dns/shared/config/index"
import { fetch_template } from "@dns/shared/helpers/fetch_template"
import { consume_notifications } from "@dns/shared/utils/notification-consumer"
import {
  close_rabbitmq_connection,
  get_rabbitmq_channel,
} from "@dns/shared/utils/rabbitmq"
import mustache from "mustache"
import type { PushNotificationPayload } from "../utils/send_push.js"

export const get_channel = () =>
  get_rabbitmq_channel(config.RABBITMQ_CONNECTION_URL)
export const close_connection = close_rabbitmq_connection

export const consume_queue = (
  callback: (data: PushNotificationPayload) => Promise<void>,
): Promise<void> =>
  consume_notifications("push", async data => {
    const template = await fetch_template(data.template_code)
    const tokens = data.push_tokens ?? []
    const results = await Promise.allSettled(
      tokens.map(token =>
        callback({
          token,
          title: mustache.render(template.subject || "", data.variables || {}),
          body: mustache.render(template.body || "", data.variables || {}),
          image: template.image_url ?? undefined,
          link: mustache.render(
            template.action_url || "",
            data.variables || {},
          ),
          data: {
            ...(template.metadata || {}),
            user_id: data.user_id,
            template_code: data.template_code,
          },
          priority: (data.priority ?? 0) > 5 ? "high" : "normal",
          ttl: 86400,
        }),
      ),
    )
    // Retrying a partial batch only targets devices whose send failed.
    const failed_tokens = tokens.filter(
      (_, index) => results[index].status === "rejected",
    )
    if (failed_tokens.length) {
      data.push_tokens = failed_tokens
      throw new Error(
        `Push delivery failed for ${failed_tokens.length} devices`,
      )
    }
  })
