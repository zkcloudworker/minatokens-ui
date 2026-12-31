import "server-only";
import type { NextApiRequest, NextApiResponse } from "next";
import { Logger } from "@logtail/next";
import { hasPrivateKey } from "@/lib/private-keys";
import { REDACTED_FIELDS } from "@/lib/server-log";
import { createHash, timingSafeEqual } from "node:crypto";
import { rateLimit } from "../rate-limit";
import { clientIpKey } from "../client-ip";
import { apiKeyOwner, isRevoked } from "./verify-key";
import { prisma } from "@/lib/db";
import {
  TokenTransaction,
  TokenState,
  JobId,
  JobResult,
  TransactionStatus,
  BalanceResponse,
  TokenTransactionType,
  JobResults,
  NonceResponse,
} from "@silvana-one/api";
import { ApiResponse, ApiName } from "./api-types";
import { debug } from "../debug";
import { getChain, getPrismaChainName } from "@/lib/chain";

const DEBUG = debug();
const { API_SECRET, MINATOKENS_API_KEY } = process.env;

const MINUTE = 60;
const LIMITS = {
  ipMemory: { name: "ipMemory", points: 120, duration: MINUTE, memoryOnly: true },
  ipRedis: { name: "ipRedis", points: 120, duration: MINUTE },
  apiMemory: { name: "apiMemory", points: 120, duration: MINUTE, memoryOnly: true },
  apiRedis: { name: "apiRedis", points: 120, duration: MINUTE },
  /** launches of tokens with an image */
  base64: { name: "base64", points: 20, duration: 24 * 60 * MINUTE },
};

/** Compares two secrets in a time that does not depend on their content. */
function isSameSecret(a: string, b: string): boolean {
  const hash = (text: string) => createHash("sha256").update(text).digest();
  return timingSafeEqual(hash(a), hash(b));
}

type LoggedApiRequest = NextApiRequest & { log: Logger };

export function apiHandler<T, V>(params: {
  name: ApiName;
  handler: (props: {
    params: T;
    name: ApiName;
    apiKeyAddress: string;
  }) => Promise<ApiResponse<V>>;
  isInternal?: boolean;
  isReadme?: boolean;
}) {
  const handle = apiHandlerInternal(params);
  return async (req: NextApiRequest, res: NextApiResponse) => {
    const log = new Logger({ source: "lambda-log", redact: REDACTED_FIELDS });
    try {
      await handle(Object.assign(req, { log }), res);
    } finally {
      await log.flush();
    }
  };
}

function apiHandlerInternal<T, V>(params: {
  name: ApiName;
  handler: (props: {
    params: T;
    name: ApiName;
    apiKeyAddress: string;
  }) => Promise<ApiResponse<V>>;
  isInternal?: boolean;
  isReadme?: boolean;
}) {
  const { name, handler, isInternal = false, isReadme = false } = params;

  return async (req: LoggedApiRequest, res: NextApiResponse) => {
    req.log.info("apiHandler", { name });
    const start = Date.now();
    if (req.method === "OPTIONS") {
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Access-Control-Allow-Methods", "*");
      res.setHeader("Access-Control-Allow-Headers", "*");
      res.status(200).end();
      return;
    }

    if (req.method !== "GET" && req.method !== "POST") {
      res.setHeader("Allow", ["GET", "POST"]);
      res.status(405).end(`Method ${req.method} Not Allowed`);
      return;
    }

    const ip = clientIpKey((name) => req.headers[name]?.toString());
    /** The owner of a verified API key. Only the calls of a known owner are saved. */
    let userKey: string | undefined;

    if (await rateLimit(LIMITS.ipMemory, ip))
      return res.status(429).json({ error: "Too many requests" });

    const apiKey = req.headers["x-api-key"];
    if (!apiKey || typeof apiKey !== "string")
      return res.status(401).json({ error: "Unauthorized" });

    function getResult(json: any): string | undefined {
      switch (name) {
        case "transaction:proof": {
          const jobResults = json as JobResults;
          if (
            jobResults.success &&
            jobResults.results &&
            jobResults.results.length > 0
          )
            return jobResults.results[0].hash;
          if (jobResults.jobStatus) return jobResults.jobStatus;
          if (jobResults.success) return jobResults.success.toString();
          return "error";
        }
        case "transaction:status":
          return (json as TransactionStatus)?.status;
        case "transaction:prove":
          return (json as JobId)?.jobId;
        case "token:launch":
          return (json as TokenTransaction)?.memo;
        case "info:token":
          return (json as TokenState)?.tokenSymbol;
        case "info:balance":
          return (json as BalanceResponse)?.balance?.toString();
        case "info:nonce":
          return (json as NonceResponse)?.nonce?.toString();
        default:
          return (json as TokenTransaction)?.memo;
      }
    }

    async function reply(status: number, json: { error: string } | V) {
      if (status !== 200) req.log.error("api reply", { status, json });
      if (userKey && !isInternal) {
        if ((json as any)?.error) {
          if (status === 200)
            req.log.error("api reply", { status, error: (json as any)?.error });
          console.error("api reply", { status, error: (json as any)?.error });
        }
        const end = Date.now();
        let error: string | undefined;
        try {
          error =
            typeof (json as any)?.error === "string"
              ? (json as any)?.error
              : (json as any)?.error
              ? JSON.stringify(json)
              : undefined;
        } catch (e) {
          error = "Unknown error";
        }
        try {
          await prisma.aPIKeyCalls.create({
            data: {
              address: userKey,
              status,
              chain: getPrismaChainName(),
              endpoint: name,
              error,
              result: getResult(json),
              responseTimeMs: end - start,
            },
          });
        } catch (error) {
          // the caller must get the answer also when the call cannot be saved
          req.log.error("Cannot save the API call", { name, status, error });
        }
      }
      res.status(status).json(json);
    }

    try {
      let caller: string;
      if (isInternal) {
        if (!MINATOKENS_API_KEY) {
          console.error("API key not set");
          return await reply(500, { error: "API key not set" });
        }
        if (!isSameSecret(apiKey, MINATOKENS_API_KEY))
          return await reply(401, { error: "Unauthorized" });
        caller = "internal";
      } else {
        if (!API_SECRET) {
          console.error("API key not set");
          return await reply(500, { error: "API key not set" });
        }
        const owner = await apiKeyOwner(apiKey);
        if (!owner) return await reply(401, { error: "Unauthorized" });
        userKey = owner.address;
        caller = owner.address;
      }

      if (await rateLimit(LIMITS.apiMemory, caller)) {
        return await reply(429, { error: "Too many requests" });
      }
      if (await rateLimit(LIMITS.ipRedis, ip)) {
        return await reply(429, { error: "Too many requests" });
      }
      if (await rateLimit(LIMITS.apiRedis, caller)) {
        return await reply(429, { error: "Too many requests" });
      }
      const params =
        req.body && typeof req.body === "object" && !Array.isArray(req.body)
          ? req.body
          : {};
      // these requests never need a key, and their values get into logs or the database
      if (/^(info|cms|activity|migration):/.test(name) && hasPrivateKey(params)) {
        return await reply(400, {
          error: "This request must not contain a private key",
        });
      }
      if (name === "token:launch" && params.uri?.imageBase64) {
        if (typeof params.uri?.imageBase64 !== "string") {
          return await reply(400, {
            error: "Invalid image, should be base64 string",
          });
        }
        if (params.uri.imageBase64.length > 2000000) {
          req.log.error("Image too large", {
            imageLength: params.uri.imageBase64.length,
          });
          return await reply(400, {
            error: "Image too large, the maximum size is 1MB",
          });
        }
        if (await rateLimit(LIMITS.base64, caller)) {
          return await reply(429, {
            error: "Too many launch with image requests",
          });
        }
      }

      if (userKey && (await isRevoked(userKey))) {
        return await reply(401, { error: "Unauthorized" });
      }

      try {
        const checked = Date.now();
        if (DEBUG)
          console.log("Rate limiting checked in", checked - start, "ms");
        const { status, json } = await handler({
          params: params as T,
          name,
          apiKeyAddress: caller,
        });
        const handled = Date.now();
        if (DEBUG) console.log("Handler executed in", handled - checked, "ms");
        return await reply(status, json);
      } catch (error) {
        req.log.error("apiHandler error", { error });
        console.error("apiHandler error", error);
        return await reply(500, { error: "Invalid request body" });
      }
    } catch (error) {
      req.log.error("apiHandler error", { error });
      console.error("apiHandler error", error);
      return res.status(500).json({ error: "Internal server error" });
    }
  };
}
