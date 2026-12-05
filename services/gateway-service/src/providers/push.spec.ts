import { randomUUID } from "node:crypto"
import type { DeliveryTask } from "@dns/shared/application/contracts"
import { worker_api } from "@dns/shared/helpers/worker_api"
import { send_push_notification } from "../../../push-service/src/utils/send_push"
import admin from "../../../push-service/node_modules/firebase-admin"
const mockSend = jest.fn(),
  mockDelete = jest.fn()
jest.mock("../../../push-service/node_modules/firebase-admin", () => ({
  __esModule: true,
  default: {
    initializeApp: jest.fn(() => ({
      messaging: () => ({ send: mockSend }),
      delete: mockDelete,
    })),
    credential: { cert: jest.fn((config: unknown) => config) },
  },
}))
jest.mock("@dns/shared/helpers/worker_api", () => ({ worker_api: jest.fn() }))
it("uses each application's pinned Firebase credentials and reports failed tokens", async () => {
  const a = randomUUID(),
    b = randomUUID()
  const task = (application_id: string): DeliveryTask => ({
    schema_version: 2,
    application_id,
    provider_config_id: randomUUID(),
    notification_id: randomUUID(),
    delivery_id: randomUUID(),
    attempt_id: randomUUID(),
    attempt: 1,
    notification_type: "push",
    recipient: { push_tokens: ["good", "bad"] },
    template: {
      id: randomUUID(),
      version: 1,
      name: "welcome",
      subject: "Hello",
      body: "Hello",
    },
    variables: {},
  })
  jest.mocked(worker_api).mockImplementation(path =>
    Promise.resolve({
      project_id: path.includes(a) ? "project-A" : "project-B",
      client_email: "service@example.test",
      private_key: "key\\nline",
    }),
  )
  mockSend.mockImplementation(({ token }: { token: string }) =>
    token === "good"
      ? Promise.resolve("accepted")
      : Promise.reject(new Error("Rejected")),
  )
  mockDelete.mockResolvedValue(undefined)
  const first = task(a),
    second = task(b)
  expect(await send_push_notification(first)).toMatchObject({
    accepted: 1,
    failed_tokens: ["bad"],
  })
  expect(await send_push_notification(second)).toMatchObject({
    accepted: 1,
    failed_tokens: ["bad"],
  })
  expect(admin.initializeApp).toHaveBeenNthCalledWith(
    1,
    {
      credential: {
        projectId: "project-A",
        clientEmail: "service@example.test",
        privateKey: "key\nline",
      },
    },
    first.attempt_id,
  )
  expect(admin.initializeApp).toHaveBeenNthCalledWith(
    2,
    {
      credential: {
        projectId: "project-B",
        clientEmail: "service@example.test",
        privateKey: "key\nline",
      },
    },
    second.attempt_id,
  )
  expect(mockDelete).toHaveBeenCalledTimes(2)
})
