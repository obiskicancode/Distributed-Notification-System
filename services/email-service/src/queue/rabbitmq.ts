import { config } from "@dns/shared/config/index"
import { fetch_template } from "@dns/shared/helpers/fetch_template"
import { consume_notifications } from "@dns/shared/utils/notification-consumer"
import {
  close_rabbitmq_connection,
  get_rabbitmq_channel,
} from "@dns/shared/utils/rabbitmq"
import mustache from "mustache"
import type { SendMailOptions } from "nodemailer"

export const get_channel = () =>
  get_rabbitmq_channel(config.RABBITMQ_CONNECTION_URL)
export const close_connection = close_rabbitmq_connection

export const consume_queue = (
  callback: (data: SendMailOptions) => Promise<void>,
): Promise<void> =>
  consume_notifications("email", async data => {
    const template = await fetch_template(data.template_code)
    await callback({
      to: data.email,
      from: config.SMTP_FROM,
      subject: mustache.render(template.subject || "", data.variables || {}),
      html: mustache.render(template.body || "", data.variables || {}),
    })
  })
