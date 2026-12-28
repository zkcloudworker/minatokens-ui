"use server";
import { checkLimits, isLimited, TOO_MANY_REQUESTS } from "@/lib/action-limit";
import {
  checkAddress as checkAddressOnServer,
  checkMintData as checkMintDataOnServer,
} from "@/lib/address";
import { algoliaGetToken as getTokenFromSearch } from "@/lib/algolia";
import {
  type AccountBalance,
  balance as balanceOnServer,
  bidInfo as bidInfoOnServer,
  getBalances as getBalancesOnServer,
  offerInfo as offerInfoOnServer,
  refreshNewOrders,
} from "@/lib/api/info/token-info";
import {
  getTokenHoldersByTokenId as getHoldersOnServer,
  getTransactionsByToken as getTransactionsOnServer,
} from "@/lib/blockberry-tokens";
import { getAccountNonce as getNonceOnServer } from "@/lib/nonce";
import {
  getOrderbook as getOrderbookOnServer,
  getTokenBids as getBidsOnServer,
  getTokenOffers as getOffersOnServer,
} from "@/lib/trade";
import {
  addressList,
  isAddress,
  isTokenId,
  shortText,
  wholeNumber,
} from "@/lib/validate";
import { algoliaGetTokenList as getTokenListOnServer } from "@/tokens/lib/search";
import { getTokenState as getTokenStateOnServer } from "@/tokens/lib/state";
import type { MintAddress } from "@/tokens/lib/token";

const tooManyRequests = {
  status: 429,
  json: { error: TOO_MANY_REQUESTS },
} as const;

export async function checkAddress(address: string | undefined) {
  await checkLimits("read");
  return checkAddressOnServer(address);
}

export async function checkMintData(item: MintAddress) {
  await checkLimits("read");
  return checkMintDataOnServer({ address: item?.address, amount: item?.amount });
}

export async function getAccountNonce(address: string) {
  await checkLimits("blockberry");
  return isAddress(address) ? getNonceOnServer(address) : undefined;
}

export async function balance(params: {
  address: string;
  tokenAddress?: string;
}) {
  if (await isLimited("read")) return tooManyRequests;
  return balanceOnServer({
    params: { address: params?.address, tokenAddress: params?.tokenAddress },
    name: "info:balance",
    apiKeyAddress: "",
  });
}

export async function getBalances(params: {
  accounts: AccountBalance[];
  tokenAddress: string;
}) {
  await checkLimits("read");
  const accounts = (Array.isArray(params?.accounts) ? params.accounts : [])
    .filter((account) => isAddress(account?.address))
    .slice(0, 200);
  return getBalancesOnServer({ accounts, tokenAddress: params.tokenAddress });
}

export async function offerInfo(params: {
  tokenAddress: string;
  offerAddress: string;
}) {
  if (await isLimited("read")) return tooManyRequests;
  return offerInfoOnServer(params);
}

export async function bidInfo(params: {
  tokenAddress: string;
  bidAddress: string;
}) {
  if (await isLimited("read")) return tooManyRequests;
  return bidInfoOnServer(params);
}

export async function getOrderbook(params: {
  tokenAddress: string;
  ownerAddress?: string;
  maxItems?: number;
}) {
  await checkLimits("read");
  const { tokenAddress, ownerAddress } = params;
  if (
    !isAddress(tokenAddress) ||
    (ownerAddress !== undefined && !isAddress(ownerAddress))
  )
    return { offers: [], bids: [] };
  await refreshNewOrders(tokenAddress);
  return getOrderbookOnServer({
    tokenAddress,
    ownerAddress,
    maxItems: wholeNumber(params.maxItems, 1, 100, 5),
  });
}

export async function getTokenBids(tokenAddresses: string[]) {
  await checkLimits("read");
  return getBidsOnServer(addressList(tokenAddresses, 100));
}

export async function getTokenOffers(tokenAddresses: string[]) {
  await checkLimits("read");
  return getOffersOnServer(addressList(tokenAddresses, 100));
}

export async function algoliaGetToken(params: { tokenAddress: string }) {
  await checkLimits("read");
  const { tokenAddress } = params;
  return isAddress(tokenAddress)
    ? getTokenFromSearch({ tokenAddress })
    : undefined;
}

export async function algoliaGetTokenList(params: {
  query?: string;
  hitsPerPage?: number;
  page?: number;
  onlyFavorites: boolean;
  favorites: string[];
  issuedByAddress?: string;
  ownedByAddress?: string;
}) {
  const { issuedByAddress, ownedByAddress } = params;
  await checkLimits(ownedByAddress ? "blockberry" : "read");
  if (
    (issuedByAddress !== undefined && !isAddress(issuedByAddress)) ||
    (ownedByAddress !== undefined && !isAddress(ownedByAddress))
  )
    return undefined;
  return getTokenListOnServer({
    query: shortText(params.query, 200),
    hitsPerPage: wholeNumber(params.hitsPerPage, 1, 100, 100),
    page: wholeNumber(params.page, 0, 1000, 0),
    onlyFavorites: params.onlyFavorites === true,
    favorites: addressList(params.favorites, 500),
    issuedByAddress,
    ownedByAddress,
  });
}

/** The state is read from the blockchain, the browser sends only the address. */
export async function getTokenState(params: { tokenAddress: string }) {
  if (await isLimited("read"))
    return { success: false, error: TOO_MANY_REQUESTS } as const;
  const { tokenAddress } = params;
  if (!isAddress(tokenAddress))
    return { success: false, error: "Invalid token address" } as const;
  return getTokenStateOnServer({ tokenAddress });
}

export async function getTokenHoldersByTokenId(params: { tokenId: string }) {
  await checkLimits("blockberry");
  const { tokenId } = params;
  return isTokenId(tokenId) ? getHoldersOnServer({ tokenId }) : undefined;
}

export async function getTransactionsByToken(params: { tokenId: string }) {
  await checkLimits("blockberry");
  const { tokenId } = params;
  return isTokenId(tokenId) ? getTransactionsOnServer({ tokenId }) : undefined;
}
