import type { Application } from "@dns/contracts"
import { config } from "@dns/runtime/config"
import {
  key_fingerprint,
  operator_message,
  public_key,
  verify_proof,
} from "@dns/runtime/http/credential-proof"
import { is_internal_request } from "@dns/runtime/http/internal-auth"
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  HttpException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common"
import { Reflector } from "@nestjs/core"
import type { FastifyRequest } from "fastify"
import type { AuditActor } from "../../infrastructure/database/audit"
import {
  redis_key,
  RedisService,
} from "../../infrastructure/redis/redis.provider"
import { ApiKeysRepository } from "../../modules/api-keys/api-keys.repository"
import {
  ACTIVATION_ONLY,
  MANAGEMENT_ONLY,
  MANAGEMENT_WRITES,
  OPERATOR_ONLY,
} from "../decorators/access.decorator"
import { INTERNAL_ONLY_KEY } from "../decorators/internal.decorator"
import { IS_PUBLIC_KEY } from "../decorators/public.decorator"
import { StoreError } from "../errors/store-error"

export type ApplicationRequest = FastifyRequest & {
  application: Application
  operator?: AuditActor
}
export type OperatorRequest = FastifyRequest & { operator: AuditActor }
export const key_actor = (request: ApplicationRequest): AuditActor => ({
  type: "key",
  id: request.application.key_id,
  request_id: request.id,
  ip: request.ip,
})

/**
 * Enforces public, internal, operator, activation, management, and rate-limit access
 * rules for gateway routes.
 *
 * Caller-supplied tenancy headers are always removed so downstream services
 * only see the application identity authenticated by the gateway.
 */
@Injectable()
export class ApplicationGuard implements CanActivate {
  constructor(
    private readonly store: ApiKeysRepository,
    private readonly reflector: Reflector,
    private readonly redis: RedisService,
  ) {}
  async canActivate(context: ExecutionContext) {
    const targets = [context.getHandler(), context.getClass()]
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets))
      return true
    const request = context.switchToHttp().getRequest<ApplicationRequest>()
    delete request.headers["x-application-id"]
    if (this.reflector.getAllAndOverride<boolean>(ACTIVATION_ONLY, targets)) {
      const minute = Math.floor(Date.now() / 60000)
      const count = await this.redis.client.eval(
        "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],120) end; return n",
        {
          keys: [redis_key(`activation-rate:${request.ip}:${minute}`)],
          arguments: [],
        },
      )
      if (Number(count) > 30)
        throw new HttpException("Activation rate limit exceeded", 429)
      return true
    }
    if (this.reflector.getAllAndOverride<boolean>(OPERATOR_ONLY, targets)) {
      const operator_public_key = config.OPERATOR_PUBLIC_KEY ?? ""
      let fingerprint: string
      try {
        public_key(operator_public_key, "ed25519")
        fingerprint = key_fingerprint(operator_public_key)
      } catch {
        throw new HttpException(
          "Operator authentication is not configured",
          503,
        )
      }
      const actor: AuditActor = {
        type: "operator",
        id: fingerprint,
        request_id: request.id,
        ip: request.ip,
      }
      const timestamp = request.headers["x-operator-timestamp"]
      const nonce = request.headers["x-operator-nonce"]
      const signature = request.headers["x-operator-signature"]
      const valid =
        typeof timestamp === "string" &&
        /^\d{10}$/.test(timestamp) &&
        Math.abs(Date.now() / 1000 - Number(timestamp)) <= 60 &&
        typeof nonce === "string" &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(
          nonce,
        ) &&
        verify_proof(
          operator_message(
            request.method,
            request.url,
            timestamp,
            nonce,
            request.body,
          ),
          signature,
          operator_public_key,
        )
      if (
        !valid ||
        !(await this.store.claim_operator_nonce(nonce, timestamp))
      ) {
        await this.store.audit_security("operator.authentication_failed", actor)
        throw new UnauthorizedException(
          "Valid signed operator request required",
        )
      }
      request.operator = actor
      await this.store.audit_security("operator.authenticated", actor)
      const minute = Math.floor(Date.now() / 60000)
      const count = await this.redis.client.eval(
        "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],120) end; return n",
        {
          keys: [redis_key(`operator-rate:${fingerprint}:${minute}`)],
          arguments: [],
        },
      )
      if (Number(count) > 30)
        throw new HttpException("Operator rate limit exceeded", 429)
      return true
    }
    if (this.reflector.getAllAndOverride<boolean>(INTERNAL_ONLY_KEY, targets)) {
      if (!is_internal_request(request.headers["x-internal-secret"]))
        throw new UnauthorizedException(
          "Internal service authentication required",
        )
      return true
    }
    try {
      request.application = await this.store.authenticate(
        request.headers["x-api-key"],
        { request_id: request.id, ip: request.ip },
      )
    } catch (error) {
      if (error instanceof StoreError)
        throw new HttpException(error.message, error.status)
      throw error
    }
    if (
      (this.reflector.getAllAndOverride<boolean>(MANAGEMENT_ONLY, targets) ||
        (this.reflector.getAllAndOverride<boolean>(
          MANAGEMENT_WRITES,
          targets,
        ) &&
          !["GET", "HEAD"].includes(request.method))) &&
      request.application.key_role !== "management"
    ) {
      await this.store.audit_security(
        "key.authorization_denied",
        key_actor(request),
        request.application.id,
      )
      throw new ForbiddenException("Application management key required")
    }
    const window = Math.floor(Date.now() / 60000)
    const allowed = await this.redis.client.eval(
      `local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],120) end; return n`,
      {
        keys: [
          redis_key(`application-rate:${request.application.id}:${window}`),
        ],
        arguments: [],
      },
    )
    if (Number(allowed) > request.application.rate_limit)
      throw new HttpException("Application rate limit exceeded", 429)
    return true
  }
}
