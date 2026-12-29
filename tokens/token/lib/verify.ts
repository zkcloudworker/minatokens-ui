import "server-only";
import { algoliaGetToken, algoliaWriteToken } from "@/lib/algolia";
import { arweaveUrl, normalizeArweaveUrl } from "@/lib/arweave-url";
import { getChain } from "@/lib/chain";
import { isMetadataReceipt } from "@/lib/metadata-receipt";
import { log as logtail } from "@/lib/server-log";
import { pickTokenInfo } from "./info";
import { readTokenState } from "./state";
import type { DeployedTokenInfo } from "./token";

const chain = getChain();
const log = logtail.with({
  chain,
  service: "verify",
});

/**
 * Adds a token to the search after its deployment. Everything comes from the
 * blockchain except the metadata: they must be exactly what this site has
 * pinned at the address that is written in the token contract.
 * Returns false while the contracts are not on the blockchain yet.
 */
export async function registerToken(params: {
  tokenAddress: string;
  hash: string;
  metadata: string;
  receipt: string;
}): Promise<boolean> {
  const { tokenAddress, hash, metadata, receipt } = params;
  try {
    if (!isMetadataReceipt(receipt, hash, metadata)) {
      log.error("registerToken: wrong receipt of the metadata", {
        tokenAddress,
      });
      return false;
    }
    const info = pickTokenInfo(JSON.parse(metadata));
    const result = await readTokenState({ tokenAddress });
    if (!result.success) {
      log.info("registerToken: cannot read the token", {
        tokenAddress,
        error: result.error,
      });
      return false;
    }
    const { tokenState } = result;
    if (normalizeArweaveUrl(tokenState.uri) !== arweaveUrl(hash)) {
      log.error("registerToken: the token has other metadata", {
        tokenAddress,
        uri: tokenState.uri,
        hash,
      });
      return false;
    }
    // an entry that exists keeps its date, rating and status
    const existing = await algoliaGetToken({ tokenAddress });
    const now = Date.now();
    const token: DeployedTokenInfo = {
      ...info,
      ...tokenState,
      symbol: tokenState.tokenSymbol,
      name: info?.name ?? tokenState.tokenSymbol,
      created: existing?.created ?? now,
      updated: now,
      chain,
      rating: existing?.rating ?? 100,
      status: existing?.status ?? "created",
    };
    if (!(await algoliaWriteToken({ tokenAddress, info: token })))
      log.error("registerToken: cannot write to the search", { tokenAddress });
    return true;
  } catch (error) {
    log.error("registerToken: catch", { error, tokenAddress });
    return false;
  }
}
