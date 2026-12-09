import { of } from "rxjs"
import { HttpService } from "@nestjs/axios"
import type { AxiosResponse } from "axios"
import type { FastifyReply, FastifyRequest } from "fastify"
import { config } from "@dns/runtime/config"
import { Fetch } from "./proxy.client"

jest.mock("@dns/runtime/http/circuit-breaker", () => ({
  __esModule: true,
  default: (operation: () => Promise<unknown>) => ({ fire: operation }),
}))
describe("Proxy service credentials", () => {
  const service = {
    Address: "localhost",
    ServiceAddress: "localhost",
    ServicePort: 3004,
    ServiceID: "users",
    ServiceName: "users",
    ServiceTags: [],
  }
  const request = {
    method: "POST",
    url: "/api/v1/auth/login",
    headers: {
      "x-internal-secret": "spoofed",
      "x-user-id": "victim",
      "x-provisioning-token": "operator-secret",
      "x-operator-signature": "operator-proof",
      "x-operator-timestamp": "1234567890",
      "x-operator-nonce": "operator-nonce",
    },
    body: {},
    query: {},
  } as unknown as FastifyRequest
  let spy: jest.SpyInstance
  beforeEach(() => {
    spy = jest
      .spyOn(HttpService.prototype, "request")
      .mockReturnValue(of({ data: { success: true } } as AxiosResponse))
  })
  afterEach(() => {
    spy.mockRestore()
  })
  it("strips caller credentials from public auth proxy requests", async () => {
    await new Fetch(service, request).fetch_service(config.TEMPLATE_SERVICE)
    expect(spy.mock.calls[0][0].headers).not.toHaveProperty("x-internal-secret")
    expect(spy.mock.calls[0][0].headers).not.toHaveProperty("x-user-id")
    expect(spy.mock.calls[0][0].headers).not.toHaveProperty(
      "x-provisioning-token",
    )
    for (const header of [
      "x-operator-signature",
      "x-operator-timestamp",
      "x-operator-nonce",
    ])
      expect(spy.mock.calls[0][0].headers).not.toHaveProperty(header)
  })
  it("uses the configured service credential only for trusted handlers", async () => {
    const original = config.INTERNAL_SERVICE_SECRET
    config.INTERNAL_SERVICE_SECRET = "configured"
    try {
      await new Fetch(service, request, true).fetch_service(
        config.TEMPLATE_SERVICE,
      )
      expect(spy.mock.calls[0][0].headers["x-internal-secret"]).toBe(
        "configured",
      )
    } finally {
      config.INTERNAL_SERVICE_SECRET = original
    }
  })
  it("preserves the upstream HTTP status documented by the service", async () => {
    spy.mockReturnValue(
      of({ status: 201, data: { success: true } } as AxiosResponse),
    )
    const code = jest.fn()
    const reply = { code } as unknown as FastifyReply
    const data = await new Fetch(service, request).fetch_service(
      config.TEMPLATE_SERVICE,
      reply,
    )
    expect(code).toHaveBeenCalledWith(201)
    expect(data).toEqual({ success: true })
  })
})
