/**
 * Names of the search indices, for example "tokens-devnet-mesa".
 *
 * ALGOLIA_INDEX_SUFFIX and NFT_ALGOLIA_INDEX_SUFFIX separate the tokens from
 * after the Mesa upgrade from the old ones. The site of the NFTs must use the
 * same suffix for the NFT index.
 */
import "server-only";
import { getAlgoliaChain } from "./chain";

export type SearchIndex = "tokens" | "standard";

export function searchIndexName(
  index: SearchIndex,
  suffix: string | undefined
): string {
  const text = suffix?.trim() ?? "";
  if (!/^(-[a-z0-9]+)*$/.test(text))
    throw new Error(
      `The suffix of the search index must look like "-mesa", it is "${text}"`
    );
  return `${index}-${getAlgoliaChain()}${text}`;
}

export function getTokenIndexName(): string {
  return searchIndexName("tokens", process.env.ALGOLIA_INDEX_SUFFIX);
}

export function getNftIndexName(): string {
  return searchIndexName("standard", process.env.NFT_ALGOLIA_INDEX_SUFFIX);
}
