import "server-only";
import { APIKeyCalls, Chain, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { verifyApiKey } from "@/lib/api/verify-key";
import { convertToPrismaChain } from "./chain";
import { wholeNumber } from "./validate";

export interface ApiCallsFilter {
  chain?: Chain;
  /** the first part of the endpoint name, for example "info" or "transaction" */
  endpoint?: string;
  /** seconds, 0 for all calls */
  timePeriod: number;
  page: number;
  itemsPerPage: number;
}

export interface ApiCallsPage {
  data: APIKeyCalls[];
  totalPages: number;
}

/** The calls that were made with this API key. */
export async function getApiCalls(
  apiKey: string,
  filter: ApiCallsFilter
): Promise<ApiCallsPage | { error: string }> {
  const owner = await verifyApiKey(apiKey);
  if (!owner) return { error: "The API key is not valid" };
  const timePeriod = wholeNumber(filter?.timePeriod, 0, 10 * 365 * 86400, 0);
  const page = wholeNumber(filter?.page, 1, 100_000, 1);
  const itemsPerPage = wholeNumber(filter?.itemsPerPage, 1, 100, 10);
  const { endpoint } = filter;
  const where: Prisma.APIKeyCallsWhereInput = {
    address: owner.address,
    chain: convertToPrismaChain(filter.chain),
    endpoint:
      typeof endpoint === "string"
        ? { startsWith: `${endpoint.slice(0, 30)}:` }
        : undefined,
    time:
      timePeriod > 0
        ? { gte: new Date(Date.now() - timePeriod * 1000) }
        : undefined,
  };
  const [totalCount, data] = await Promise.all([
    prisma.aPIKeyCalls.count({ where }),
    prisma.aPIKeyCalls.findMany({
      where,
      orderBy: { time: "desc" },
      skip: (page - 1) * itemsPerPage,
      take: itemsPerPage,
    }),
  ]);
  return { data, totalPages: Math.ceil(totalCount / itemsPerPage) };
}
