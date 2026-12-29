import "server-only";
import Redis from "ioredis";
import { RateLimiterMemory, RateLimiterRedis } from "rate-limiter-flexible";
import { log as logtail } from "@/lib/server-log";
import { getChain } from "./chain";
const log = logtail.with({
  chain: getChain(),
  service: "rate-limit",
});

export interface RateLimit {
  name: string;
  points: number;
  /** seconds */
  duration: number;
  /** Counted separately in every running copy of the site, without Redis. For cheap and frequent calls. */
  memoryOnly?: boolean;
}

interface Limiter {
  memory: RateLimiterMemory;
  redis?: RateLimiterRedis;
}

const REDIS_TIMEOUT = 2000;
/** Redis is not asked for this time after an error, otherwise every call waits for the timeout */
const REDIS_PAUSE = 30_000;

let redis: Redis | undefined;
let redisPausedUntil = 0;
const limiters = new Map<string, Limiter>();
let lastLogged = 0;

/** At most one message in a minute, a blocked caller can repeat the call very often. */
function logOften(message: string, details: object) {
  if (Date.now() - lastLogged < 60_000) return;
  lastLogged = Date.now();
  log.error(message, details);
}

function getRedis(): Redis | undefined {
  const url = process.env.RATE_LIMIT_KV_URL;
  if (!url) {
    logOften("RATE_LIMIT_KV_URL is not set, the limits are only in memory", {});
    return undefined;
  }
  if (!redis) {
    redis = new Redis(url, {
      connectTimeout: REDIS_TIMEOUT,
      commandTimeout: REDIS_TIMEOUT,
      maxRetriesPerRequest: 1,
      retryStrategy: (times) => Math.min(times * 200, 5000),
    });
    redis.on("error", (error) => {
      redisPausedUntil = Date.now() + REDIS_PAUSE;
      logOften("Redis error", { error });
    });
    redis.on("ready", () => {
      redisPausedUntil = 0;
    });
  }
  return redis;
}

function getLimiter(limit: RateLimit): Limiter {
  const existing = limiters.get(limit.name);
  if (existing) return existing;
  const options = {
    keyPrefix: `rate-limit-${limit.name}`,
    points: limit.points,
    duration: limit.duration,
  };
  const memory = new RateLimiterMemory(options);
  const storeClient = limit.memoryOnly ? undefined : getRedis();
  const limiter: Limiter = {
    memory,
    redis: storeClient
      ? new RateLimiterRedis({
          ...options,
          storeClient,
          inMemoryBlockOnConsumed: limit.points + 10,
          inMemoryBlockDuration: Math.min(120, limit.duration),
          // counts instead of Redis if this call to Redis fails
          insuranceLimiter: memory,
        })
      : undefined,
  };
  limiters.set(limit.name, limiter);
  return limiter;
}

/** Counts one call. Returns true if the caller has no calls left. */
export async function rateLimit(
  limit: RateLimit,
  key: string
): Promise<boolean> {
  try {
    const { memory, redis } = getLimiter(limit);
    const start = Date.now();
    if (!redis || start < redisPausedUntil) await memory.consume(key);
    else {
      await redis.consume(key);
      if (Date.now() - start >= REDIS_TIMEOUT)
        redisPausedUntil = Date.now() + REDIS_PAUSE;
    }
    return false;
  } catch (error) {
    if (error instanceof Error)
      log.error("Rate limiter error", { name: limit.name, error });
    else logOften("Rate limit reached", { name: limit.name, key });
    return true;
  }
}
