import type {
  DeliveryTask,
  PushConfiguration,
} from "@dns/shared/application/contracts"
import { worker_api } from "@dns/shared/helpers/worker_api"
import admin from "firebase-admin"
import mustache from "mustache"
/**
 * Sends a push notification to every destination using the pinned Firebase
 * configuration.
 *
 * A Firebase app is created per attempt and deleted afterwards so credentials
 * are not shared across applications.
 *
 * @param task - Claimed push delivery task.
 * @returns Accepted count, rejected tokens, and an optional error summary.
 */
export async function send_push_notification(task: DeliveryTask) {
  const settings = await worker_api<PushConfiguration>(
    `/applications/${task.application_id}/configurations/push/${task.provider_config_id}`,
  )
  const app = admin.initializeApp(
    {
      credential: admin.credential.cert({
        projectId: settings.project_id,
        clientEmail: settings.client_email,
        privateKey: settings.private_key.replace(/\\n/g, "\n"),
      }),
    },
    task.attempt_id,
  )
  const tokens = task.recipient.push_tokens ?? []
  try {
    const results = await Promise.allSettled(
      tokens.map(token =>
        app.messaging().send({
          token,
          notification: {
            title: mustache.render(task.template.subject, task.variables),
            body: mustache.render(task.template.body, task.variables),
            ...(task.template.image_url
              ? { imageUrl: task.template.image_url }
              : {}),
          },
          data: task.template.metadata ?? {},
          android: { priority: (task.priority ?? 0) > 5 ? "high" : "normal" },
          ...(task.template.action_url
            ? {
                webpush: {
                  fcmOptions: {
                    link: mustache.render(
                      task.template.action_url,
                      task.variables,
                    ),
                  },
                },
              }
            : {}),
        }),
      ),
    )
    const failed_tokens = tokens.filter(
      (_, index) => results[index].status === "rejected",
    )
    return {
      accepted: tokens.length - failed_tokens.length,
      failed_tokens,
      ...(failed_tokens.length
        ? { error: "Some push destinations were rejected by the provider" }
        : {}),
    }
  } finally {
    await app.delete()
  }
}
