"use server";
import { checkLimits, isLimited, TOO_MANY_REQUESTS } from "@/lib/action-limit";
import {
  type ApiCallsFilter,
  type ApiCallsPage,
  getApiCalls as getApiCallsOnServer,
} from "@/lib/api-calls";
import { generateSubscription as subscribeOnServer } from "@/lib/api/key";
import {
  batchLikesCounts as batchLikesCountsOnServer,
  getLike as getLikeOnServer,
  getUsersLikes as getUsersLikesOnServer,
  likesCount as likesCountOnServer,
  writeLike as writeLikeOnServer,
} from "@/lib/likes";
import { addressList, isAddress } from "@/lib/validate";

export async function writeLike(params: {
  tokenAddress: string;
  userAddress: string;
}): Promise<boolean> {
  if (await isLimited("like")) return false;
  const { tokenAddress, userAddress } = params;
  if (!isAddress(tokenAddress) || !isAddress(userAddress)) return false;
  return writeLikeOnServer({ tokenAddress, userAddress });
}

export async function getLike(params: {
  tokenAddress: string;
  userAddress: string;
}): Promise<boolean> {
  await checkLimits("read");
  const { tokenAddress, userAddress } = params;
  if (!isAddress(tokenAddress) || !isAddress(userAddress)) return false;
  return getLikeOnServer({ tokenAddress, userAddress });
}

export async function likesCount(params: {
  tokenAddress: string;
}): Promise<number> {
  await checkLimits("read");
  const { tokenAddress } = params;
  return isAddress(tokenAddress) ? likesCountOnServer({ tokenAddress }) : 0;
}

export async function batchLikesCounts(tokenAddresses: string[]) {
  await checkLimits("read");
  return batchLikesCountsOnServer({
    tokens: addressList(tokenAddresses, 100).map((address) => ({ address })),
  });
}

export async function getUsersLikes(params: { userAddress: string }) {
  await checkLimits("read");
  const { userAddress } = params;
  return isAddress(userAddress) ? getUsersLikesOnServer({ userAddress }) : [];
}

/** The API calls of a developer. Only the owner of the API key can see them. */
export async function getApiCalls(
  apiKey: string,
  filter: ApiCallsFilter
): Promise<ApiCallsPage | { error: string }> {
  if (await isLimited("read")) return { error: TOO_MANY_REQUESTS };
  return getApiCallsOnServer(apiKey, filter);
}

export async function generateSubscription(email: string) {
  if (await isLimited("email"))
    return { status: 429, json: { error: TOO_MANY_REQUESTS } } as const;
  if (typeof email !== "string" || email.length > 200)
    return { status: 400, json: { error: "Invalid email" } } as const;
  return subscribeOnServer(email);
}
