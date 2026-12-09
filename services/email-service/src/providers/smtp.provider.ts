import type { DeliveryTask, EmailConfiguration } from "@dns/contracts"
import { worker_api } from "@dns/runtime/service-clients/gateway"
import mustache from "mustache"
import nodemailer from "nodemailer"
/**
 * Renders and sends an email using the configuration pinned to the task.
 *
 * A transport is created per task so one application's credentials are never
 * reused for another application's delivery.
 *
 * @param task - Claimed email delivery task.
 * @returns The number of destinations accepted by the SMTP provider.
 */
export default async function send_mail(task: DeliveryTask) {
  const settings = await worker_api<EmailConfiguration & { from?: string }>(
    `/applications/${task.application_id}/configurations/email/${task.provider_config_id}`,
  )
  // Jobs accepted before send requests supplied a sender use their pinned value.
  const from = task.from ?? settings.from
  if (!from) throw new Error("Email sender is missing")
  const transport = nodemailer.createTransport({
    host: settings.host,
    port: settings.port,
    secure: settings.secure,
    requireTLS: settings.require_tls ?? !settings.secure,
    auth: settings.user
      ? { user: settings.user, pass: settings.password }
      : undefined,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 30000,
  })
  try {
    const result = await transport.sendMail({
      from,
      to: task.recipient.email,
      subject: mustache.render(task.template.subject, task.variables),
      html: mustache.render(task.template.body, task.variables),
    })
    if (!result.accepted?.length) throw new Error("Email was not accepted")
    return { accepted: 1 }
  } finally {
    transport.close()
  }
}
