import "server-only";
import { headers } from "next/headers";
import { clientIpKey } from "./client-ip";
import { rateLimit } from "./rate-limit";

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

interface Window {
  points: number;
  duration: number;
  memoryOnly?: boolean;
}

/**
 * The limits of the functions that a browser can call.
 * `caller` is for one IP address, `everyone` is for the whole site in a day.
 */
const LIMITS = {
  /** the database, the search and the Mina node */
  read: { caller: [{ points: 600, duration: MINUTE, memoryOnly: true }] },
  /** Blockberry, its plan has a limited number of calls */
  blockberry: { caller: [{ points: 60, duration: MINUTE }] },
  build: {
    caller: [
      { points: 60, duration: MINUTE },
      { points: 1000, duration: DAY },
    ],
  },
  prove: {
    caller: [
      { points: 60, duration: MINUTE },
      { points: 500, duration: DAY },
    ],
    everyone: 5000,
  },
  /** a transaction is sent again while the node does not accept it */
  send: { caller: [{ points: 120, duration: MINUTE }] },
  upload: {
    caller: [
      { points: 20, duration: HOUR },
      { points: 60, duration: DAY },
    ],
    everyone: 1000,
  },
  ai: { caller: [{ points: 15, duration: DAY }], everyone: 300 },
  email: { caller: [{ points: 5, duration: DAY }], everyone: 300 },
  like: { caller: [{ points: 120, duration: HOUR }] },
} satisfies Record<string, { caller: Window[]; everyone?: number }>;

export const TOO_MANY_REQUESTS = "Too many requests, please try again later";

/** Counts one call from the current browser. Returns true if it has no calls left. */
export async function isLimited(group: keyof typeof LIMITS): Promise<boolean> {
  const limits: { caller: Window[]; everyone?: number } = LIMITS[group];
  const requestHeaders = await headers();
  const key = clientIpKey((name) => requestHeaders.get(name));
  for (const { points, duration, memoryOnly } of limits.caller) {
    const name = `site-${group}-${duration}`;
    if (await rateLimit({ name, points, duration, memoryOnly }, key))
      return true;
  }
  return limits.everyone === undefined
    ? false
    : rateLimit(
        {
          name: `site-${group}-everyone`,
          points: limits.everyone,
          duration: DAY,
        },
        "everyone"
      );
}

/** The same as `isLimited`, for the functions that cannot return an error. */
export async function checkLimits(group: keyof typeof LIMITS): Promise<void> {
  if (await isLimited(group)) throw new Error(TOO_MANY_REQUESTS);
}
