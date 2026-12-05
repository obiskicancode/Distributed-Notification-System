import { config } from "@dns/shared/config/index"
import logger from "@dns/shared/utils/logger"
import {
  Global,
  Injectable,
  Module,
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common"
import { createClient } from "redis"

/**
 * Redis-backed cache and atomic coordination primitives used by the gateway.
 */
@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  readonly client: ReturnType<typeof createClient> = createClient({
    socket: { host: config.REDIS_HOST, port: config.REDIS_PORT },
  })

  async onModuleInit() {
    this.client.on("error", error =>
      logger.error(error, "Redis connection error"),
    )
    await this.client.connect()
  }

  async onModuleDestroy() {
    if (this.client.isOpen) await this.client.quit()
  }

  /**
   * Reads and JSON-decodes a cached value.
   */
  async get<T>(key: string): Promise<T | undefined> {
    const value = await this.client.get(key)
    return value === null ? undefined : (JSON.parse(value) as T)
  }

  /**
   * Stores a JSON value with a millisecond TTL.
   */
  async set(key: string, value: unknown, ttl: number) {
    await this.client.set(key, JSON.stringify(value), { PX: ttl })
  }

  /**
   * Deletes a cache key.
   */
  async del(key: string) {
    await this.client.del(key)
  }

  /**
   * Atomically reserves a key when it does not already exist.
   */
  async reserve(key: string, value: unknown, ttl: number): Promise<boolean> {
    return (
      (await this.client.set(key, JSON.stringify(value), {
        NX: true,
        PX: ttl,
      })) === "OK"
    )
  }

  /**
   * Releases a reservation only when it belongs to the given delivery.
   */
  async release(key: string, delivery_id: string) {
    await this.client.eval(
      `
      local value = redis.call('GET', KEYS[1])
      if value and cjson.decode(value).delivery_id == ARGV[1] then
        return redis.call('DEL', KEYS[1])
      end
      return 0
    `,
      { keys: [key], arguments: [delivery_id] },
    )
  }

  /**
   * Merges a status patch into a delivery record owned by the caller.
   *
   * @returns `false` when the record is missing or owned by another delivery.
   */
  async update_status(
    key: string,
    delivery_id: string,
    update: unknown,
    ttl: number,
  ): Promise<boolean> {
    const result = await this.client.eval(
      `
      local value = redis.call('GET', KEYS[1])
      if not value then return 0 end
      local record = cjson.decode(value)
      if record.delivery_id ~= ARGV[1] then return 0 end
      local patch = cjson.decode(ARGV[2])
      if record.status == 'delivered' then return 1 end
      for k,v in pairs(patch) do record[k] = v end
      redis.call('SET', KEYS[1], cjson.encode(record), 'PX', ARGV[3])
      return 1
    `,
      {
        keys: [key],
        arguments: [delivery_id, JSON.stringify(update), String(ttl)],
      },
    )
    return result === 1
  }
}

/**
 * Global module providing the Redis service.
 */
@Global()
@Module({ providers: [RedisService], exports: [RedisService] })
export class RedisModule {}
