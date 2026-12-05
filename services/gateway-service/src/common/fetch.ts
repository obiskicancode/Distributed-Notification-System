import { config } from "@dns/shared/config/index"
import type { Service } from "@dns/shared/types/index"
import circuit_breaker from "@dns/shared/utils/circuit_breaker"
import { HttpService } from "@nestjs/axios"
import { Injectable } from "@nestjs/common"
import { AxiosResponse } from "axios"
import { FastifyReply, FastifyRequest } from "fastify"
import { firstValueFrom } from "rxjs"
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

  async fetch_service(service_name: string, reply?: FastifyReply) {
    // Replace unreachable IPs with localhost
    const host = config.SERVICE_DISCOVERY_USE_LOCALHOST
      ? "localhost"
      : this.service.ServiceAddress || this.service.Address

    const target_url = `http://${host}:${this.service.ServicePort}${this.request.url}`

    // Clean headers to avoid conflicts
    const cleanHeaders = { ...this.request.headers }
    delete cleanHeaders["content-length"]
    delete cleanHeaders["host"]
    // Only the gateway may supply the service credential.
    delete cleanHeaders["x-internal-secret"]
    if (this.trusted)
      cleanHeaders["x-internal-secret"] = config.INTERNAL_SERVICE_SECRET
    else delete cleanHeaders["x-user-id"]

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

    // Preserve documented upstream statuses (for example 201 on registration).
    if (reply) reply.code(res.status)
    return res.data as Record<string, unknown>
  }
}
