import { config } from "@dns/runtime/config"
import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
  HttpException,
  ForbiddenException,
} from "@nestjs/common"
import { Reflector } from "@nestjs/core"
import type { FastifyRequest } from "fastify"
import type { Application } from "@dns/contracts"
import { StoreError } from "../errors/store-error"
import { is_internal_request } from "@dns/runtime/http/internal-auth"
import { INTERNAL_ONLY_KEY } from "../decorators/internal.decorator"
import { IS_PUBLIC_KEY } from "../decorators/public.decorator"
import { ApiKeysRepository } from "../../modules/api-keys/api-keys.repository"
import { matches_secret, hash_secret } from "../security/crypto"
import {
  MANAGEMENT_ONLY,
  PROVISIONING_ONLY,
  MANAGEMENT_WRITES,
} from "../decorators/access.decorator"
import { RedisService } from "../../infrastructure/redis/redis.provider"

/**
 * Fastify request augmented with the authenticated application.
 */
export type ApplicationRequest = FastifyRequest & { application: Application }

/**
 * Enforces public, internal, provisioning, management, and rate-limit access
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
    if (this.reflector.getAllAndOverride<boolean>(PROVISIONING_ONLY, targets)) {
      const expected = config.PROVISIONING_TOKEN
      if (!expected || expected.length < 32)
        throw new HttpException(
          "Application provisioning is not configured",
          503,
        )
      const actual = request.headers["x-provisioning-token"]
      if (
        typeof actual !== "string" ||
        !matches_secret(actual, hash_secret(expected))
      )
        throw new UnauthorizedException("Valid provisioning token required")
      const minute = Math.floor(Date.now() / 60000)
      const count = await this.redis.client.eval(
        `local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],120) end; return n`,
        { keys: [`provisioning-rate:${request.ip}:${minute}`], arguments: [] },
      )
      if (Number(count) > 30)
        throw new HttpException("Provisioning rate limit exceeded", 429)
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
    )
      throw new ForbiddenException("Application management key required")
    const window = Math.floor(Date.now() / 60000)
    const allowed = await this.redis.client.eval(
      `local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],120) end; return n`,
      {
        keys: [`application-rate:${request.application.id}:${window}`],
        arguments: [],
      },
    )
    if (Number(allowed) > request.application.rate_limit)
      throw new HttpException("Application rate limit exceeded", 429)
    return true
  }
}
