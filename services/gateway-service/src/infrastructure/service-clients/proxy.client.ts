import { config } from "@dns/runtime/config"
import type { Service } from "@dns/contracts"
import circuit_breaker from "@dns/runtime/http/circuit-breaker"
import { HttpService } from "@nestjs/axios"
import { Injectable } from "@nestjs/common"
import { AxiosResponse } from "axios"
import { FastifyReply, FastifyRequest } from "fastify"
import { firstValueFrom } from "rxjs"
/**
 * Forwards the current request to an upstream service through a circuit
 * breaker.
 *
 * Caller-supplied tenancy and credentials are stripped. A trusted forwarder
 * may add the internal service secret and the authenticated application ID.
 */
@Injectable()
export class Fetch {
  private service: Service
  private request: FastifyRequest
  private httpService: HttpService

  constructor(
    service: Service,
    request: FastifyRequest,
    private readonly trusted = false,
  ) {
    this.httpService = new HttpService()
    this.service = service
    this.request = request
  }

  /**
   * Proxies the current request to the configured upstream service.
   *
   * @param service_name - Service name used for breaker logging.
   * @param reply - Optional Fastify reply whose status mirrors the upstream.
   * @returns The upstream response body.
   */
  async fetch_service(service_name: string, reply?: FastifyReply) {
    const host = config.SERVICE_DISCOVERY_USE_LOCALHOST
      ? "localhost"
      : this.service.ServiceAddress || this.service.Address

    const target_url = `http://${host}:${this.service.ServicePort}${this.request.url.split("?")[0]}`

    const cleanHeaders = { ...this.request.headers }
    delete cleanHeaders["content-length"]
    delete cleanHeaders["host"]
    delete cleanHeaders["x-internal-secret"]
    delete cleanHeaders["x-api-key"]
    delete cleanHeaders["x-provisioning-token"]
    delete cleanHeaders["x-operator-signature"]
    delete cleanHeaders["x-operator-timestamp"]
    delete cleanHeaders["x-operator-nonce"]
    delete cleanHeaders["x-application-id"]
    if (this.trusted) {
      cleanHeaders["x-internal-secret"] = config.INTERNAL_SERVICE_SECRET
      const application = (
        this.request as FastifyRequest & { application?: { id: string } }
      ).application
      if (application) cleanHeaders["x-application-id"] = application.id
    }
    delete cleanHeaders["x-user-id"]

    const res = await circuit_breaker<AxiosResponse>(
      () =>
        firstValueFrom(
          this.httpService.request({
            method: this.request.method,
            url: target_url,
            data: this.request.body,
            headers: cleanHeaders,
            params: this.request.query,
          }),
        ),
      service_name,
    ).fire()

    if (reply) reply.code(res.status)
    return res.data as Record<string, unknown>
  }
}
