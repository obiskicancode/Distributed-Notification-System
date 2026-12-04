import { RedisService } from "./redis.provider"
import { config } from "@dns/shared/config/index"

const integration = process.env.TEST_REDIS_PORT ? describe : describe.skip
integration("Shared Redis reservations", () => {
  let a: RedisService
  let b: RedisService
  const key = `audit:${process.pid}`
  beforeAll(async () => {
    config.REDIS_HOST = "127.0.0.1"
    config.REDIS_PORT = Number(process.env.TEST_REDIS_PORT)
    a = new RedisService()
    b = new RedisService()
    await Promise.all([a.onModuleInit(), b.onModuleInit()])
  })
  afterEach(async () => {
    await a.del(key)
  })
  afterAll(async () => {
    await Promise.all([a.onModuleDestroy(), b.onModuleDestroy()])
  })
  it("persists shared state and permits exactly one reservation", async () => {
    const record = { delivery_id: "current", status: "pending" }
    const results = await Promise.all([
      a.reserve(key, record, 60000),
      b.reserve(key, record, 60000),
    ])
    expect(results.sort()).toEqual([false, true])
    await expect(b.get(key)).resolves.toEqual(record)
  })
  it("cannot release or update a newer delivery using a stale credential", async () => {
    await a.reserve(key, { delivery_id: "new", status: "pending" }, 60000)
    await b.release(key, "old")
    expect(
      await a.update_status(key, "old", { status: "delivered" }, 60000),
    ).toBe(false)
    expect(await b.get(key)).toEqual({ delivery_id: "new", status: "pending" })
    expect(
      await b.update_status(key, "new", { status: "delivered" }, 60000),
    ).toBe(true)
    await a.update_status(key, "new", { status: "failed" }, 60000)
    expect(await a.get(key)).toEqual({
      delivery_id: "new",
      status: "delivered",
    })
  })
})
