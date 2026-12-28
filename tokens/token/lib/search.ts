import "server-only";
import { searchClient } from "@algolia/client-search";
import { DeployedTokenInfo } from "./token";
import { normalizeTokenInfoUrls } from "@/lib/arweave-url";
import {
  getAllTokensByAddress,
  BlockberryTokenData,
} from "@/lib/blockberry-tokens";
import { getTokenIndexName } from "@/lib/algolia-index";
import { getChain } from "@/lib/chain";
import { log as logtail } from "@/lib/server-log";
const chain = getChain();
const log = logtail.with({
  chain,
  service: "search",
});

const { ALGOLIA_KEY, ALGOLIA_PROJECT } = process.env;
if (ALGOLIA_KEY === undefined) throw new Error("ALGOLIA_KEY is undefined");
if (ALGOLIA_PROJECT === undefined)
  throw new Error("ALGOLIA_PROJECT is undefined");

const client = searchClient(ALGOLIA_PROJECT, ALGOLIA_KEY);
const indexName = getTokenIndexName();

export interface AlgoliaTokenList {
  hits: DeployedTokenInfo[];
  nbHits: number;
  page: number;
  nbPages: number;
  hitsPerPage: number;
  exhaustiveNbHits: boolean;
  exhaustiveTypo: boolean;
  exhaustive: { nbHits: boolean; typo: boolean };
  processingTimeMS: number;
}

export async function algoliaGetTokenList(params: {
  query?: string;
  hitsPerPage?: number;
  page?: number;
  onlyFavorites: boolean;
  favorites: string[];
  issuedByAddress?: string;
  ownedByAddress?: string;
}): Promise<AlgoliaTokenList | undefined> {
  const {
    onlyFavorites,
    favorites,
    issuedByAddress,
    ownedByAddress,
  } = params;

  const query = params.query ?? "";
  const hitsPerPage = params.hitsPerPage ?? 100;
  const page = params.page ?? 0;

  async function filterFromBlockberryTokens(
    blockberryTokensPromise: Promise<BlockberryTokenData[]> | undefined
  ): Promise<string | undefined> {
    if (blockberryTokensPromise === undefined) return undefined;
    const blockberryTokens = await blockberryTokensPromise;
    if (blockberryTokens.length === 0) return undefined;
    return blockberryTokens
      .map((token) => `tokenId:${token.tokenId}`)
      .join(" OR ");
  }

  async function listFromBlockberryTokens(
    blockberryTokensPromise: Promise<BlockberryTokenData[]> | undefined
  ): Promise<string[]> {
    if (blockberryTokensPromise === undefined) return [];
    const blockberryTokens = await blockberryTokensPromise;
    if (blockberryTokens.length === 0) return [];
    return blockberryTokens.map((token) => token.tokenId);
  }

  try {
    let tokenList: AlgoliaTokenList | undefined = undefined;
    const blockberryTokensPromise = ownedByAddress
      ? getAllTokensByAddress({
          account: ownedByAddress,
        })
      : undefined;

    if (onlyFavorites && issuedByAddress !== undefined) {
      if (favorites.length > 0) {
        const filters = favorites
          .map((tokenAddress) => `tokenAddress:${tokenAddress}`)
          .join(" OR ");

        const result = await client.searchSingleIndex({
          indexName,
          searchParams: {
            query,
            hitsPerPage: 1000,
            page: 0,
            facetFilters: [`adminAddress:${issuedByAddress}`, `status:created`],
            filters,
          },
        });
        tokenList = result?.hits
          ? (result as unknown as AlgoliaTokenList)
          : undefined;
        if (ownedByAddress && tokenList?.hits !== undefined) {
          const blockberryTokenIdsList = await listFromBlockberryTokens(
            blockberryTokensPromise
          );
          tokenList.hits = tokenList.hits.filter((token) =>
            blockberryTokenIdsList.includes(token.tokenId)
          );
        }
      }
    } else if (onlyFavorites) {
      if (favorites.length > 0) {
        const filters = favorites
          .map((tokenAddress) => `tokenAddress:${tokenAddress}`)
          .join(" OR ");
        const result = await client.searchSingleIndex({
          indexName,
          searchParams: {
            query,
            hitsPerPage: ownedByAddress ? 1000 : hitsPerPage,
            page: ownedByAddress ? 0 : page,
            filters: favorites.length > 0 ? filters : undefined,
            facetFilters: [`status:created`],
          },
        });
        tokenList = result?.hits
          ? (result as unknown as AlgoliaTokenList)
          : undefined;
        if (ownedByAddress && tokenList?.hits !== undefined) {
          const blockberryTokenIdsList = await listFromBlockberryTokens(
            blockberryTokensPromise
          );
          tokenList.hits = tokenList.hits.filter((token) =>
            blockberryTokenIdsList.includes(token.tokenId)
          );
        }
      }
    } else if (issuedByAddress !== undefined) {
      const result = await client.searchSingleIndex({
        indexName,
        searchParams: {
          query,
          hitsPerPage: ownedByAddress ? 1000 : hitsPerPage,
          page: ownedByAddress ? 0 : page,
          facetFilters: [`adminAddress:${issuedByAddress}`, `status:created`],
        },
      });
      tokenList = result?.hits
        ? (result as unknown as AlgoliaTokenList)
        : undefined;
      if (ownedByAddress && tokenList?.hits !== undefined) {
        const blockberryTokenIdsList = await listFromBlockberryTokens(
          blockberryTokensPromise
        );
        tokenList.hits = tokenList.hits.filter((token) =>
          blockberryTokenIdsList.includes(token.tokenId)
        );
      }
    } else if (ownedByAddress !== undefined) {
      const filters = await filterFromBlockberryTokens(blockberryTokensPromise);
      if (filters !== undefined) {
        const result = await client.searchSingleIndex({
          indexName,
          searchParams: {
            query,
            hitsPerPage,
            page,
            filters,
            facetFilters: [`status:created`],
          },
        });
        tokenList = result?.hits
          ? (result as unknown as AlgoliaTokenList)
          : undefined;
      }
    } else {
      const result = await client.searchSingleIndex({
        indexName,
        searchParams: {
          query,
          hitsPerPage,
          page,
          facetFilters: [`status:created`],
        },
      });
      tokenList = result?.hits
        ? (result as unknown as AlgoliaTokenList)
        : undefined;
    }

    // Strip the now-broken `/filename` suffix from arweave image/uri URLs.
    if (tokenList?.hits) {
      tokenList.hits = tokenList.hits.map(normalizeTokenInfoUrls);
    }
    return tokenList;
  } catch (error: any) {
    log.info("algoliaGetToken error:", {
      error: error?.message ?? String(error),
      params,
    });
    return undefined;
  }
}
