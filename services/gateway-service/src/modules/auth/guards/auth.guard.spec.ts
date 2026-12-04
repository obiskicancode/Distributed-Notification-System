import { ExecutionContext } from "@nestjs/common"
import { Reflector } from "@nestjs/core"
import { JwtService } from "@nestjs/jwt"
import { config } from "@dns/shared/config/index"
import { AuthGuard } from "./auth.guard"
import { UserService } from "../../user/user.service"
import {
  INTERNAL_ONLY_KEY,
  IS_INTERNAL_KEY,
} from "../../../decorators/isInternal.decorator"

function context(headers: Record<string, string>): ExecutionContext {
  return {
    getHandler: () => null,
    getClass: () => null,
    switchToHttp: () => ({ getRequest: () => ({ headers }) }),
  } as unknown as ExecutionContext
}
describe("Internal authentication", () => {
  const jwt = { verifyAsync: jest.fn() }
  const reflector = { getAllAndOverride: jest.fn() }
  const users = { get_user: jest.fn() }
  const guard = new AuthGuard(
    jwt as unknown as JwtService,
    reflector as unknown as Reflector,
    users as unknown as UserService,
  )
  const original = config.INTERNAL_SERVICE_SECRET
  afterEach(() => {
    config.INTERNAL_SERVICE_SECRET = original
    jest.clearAllMocks()
  })
  it("rejects a missing secret even when both sides are undefined", async () => {
    config.INTERNAL_SERVICE_SECRET = undefined as unknown as string
    reflector.getAllAndOverride.mockImplementation(
      (key: string) => key === IS_INTERNAL_KEY,
    )
    await expect(guard.canActivate(context({}))).rejects.toThrow()
  })
  it("rejects ordinary bearer tokens on worker-only routes", async () => {
    config.INTERNAL_SERVICE_SECRET = "configured"
    reflector.getAllAndOverride.mockImplementation(
      (key: string) => key === INTERNAL_ONLY_KEY,
    )
    await expect(
      guard.canActivate(context({ authorization: "Bearer token" })),
    ).rejects.toThrow("Internal service")
    expect(jwt.verifyAsync).not.toHaveBeenCalled()
  })
  it("accepts a correct service secret", async () => {
    config.INTERNAL_SERVICE_SECRET = "configured"
    reflector.getAllAndOverride.mockImplementation(
      (key: string) => key === INTERNAL_ONLY_KEY,
    )
    await expect(
      guard.canActivate(context({ "x-internal-secret": "configured" })),
    ).resolves.toBe(true)
  })
})
