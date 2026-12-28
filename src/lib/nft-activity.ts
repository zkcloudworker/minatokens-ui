import "server-only";
import { NftTransaction } from "@silvana-one/api";
import { recordActivity } from "./activity";
import type { RecordActivityParams } from "./activity-types";
import { getPrismaChainName } from "./chain";
import { log as logtail } from "@/lib/server-log";
import { pendingHashes } from "./token-activity";
import { MINA_DECIMALS, toUnits } from "./units";

const log = logtail.with({ service: "nft-activity" });

type NftActivity = Pick<RecordActivityParams, "activityType" | "activityData"> & {
  /** in MINA, as in the request */
  price?: number;
};

/** What a transaction does, for the activity of its sender. */
export function nftActivity(tx: NftTransaction): NftActivity | undefined {
  const { request, sender, symbol: tokenSymbol } = tx;
  const collectionAddress = request.collectionAddress ?? "";
  const nft = {
    collectionAddress,
    nftId: request.nftAddress ?? "",
    tokenSymbol,
  };
  switch (request.txType) {
    case "nft:launch":
      return {
        activityType: "NFT_LAUNCH",
        activityData: {
          collectionAddress,
          collectionName: request.collectionName,
          collectionSymbol: tokenSymbol,
          adminContractAddress: request.adminContractAddress ?? "",
          metadataRoot: tx.metadataRoot?.toString(),
        },
      };
    case "nft:mint":
      return {
        activityType: "NFT_MINT",
        activityData: {
          ...nft,
          nftId: request.nftMintParams.address ?? "",
          recipientAddress: request.nftMintParams.data.owner,
        },
      };
    case "nft:transfer":
      return {
        activityType: "NFT_TRANSFER",
        activityData: {
          ...nft,
          fromAddress: request.nftTransferParams.from ?? sender,
          toAddress: request.nftTransferParams.to,
        },
      };
    case "nft:approve":
      return {
        activityType: "NFT_APPROVE",
        activityData: {
          ...nft,
          // without an address, the approval is removed
          approvedAddress: request.nftApproveParams.to,
          ownerAddress: sender,
        },
      };
    case "nft:sell":
      return {
        activityType: "NFT_SELL",
        activityData: { ...nft, sellerAddress: sender },
        price: request.nftSellParams.price,
      };
    case "nft:buy":
      return {
        activityType: "NFT_BUY",
        activityData: {
          ...nft,
          buyerAddress: request.nftBuyParams.buyer ?? sender,
        },
        price: request.nftBuyParams.price,
      };
    default:
      return undefined;
  }
}

/** Records the transactions of a proving job. Errors are only logged, the job is already running. */
export async function recordNftActivities(params: {
  jobId: string;
  txs: NftTransaction[];
}): Promise<void> {
  const { jobId, txs } = params;
  for (const [index, tx] of txs.entries())
    try {
      const activity = nftActivity(tx);
      if (!activity) continue;
      const { price, ...details } = activity;
      const nanomina = toUnits(price, MINA_DECIMALS);
      await recordActivity({
        ...details,
        userAddress: tx.sender,
        txHash: pendingHashes(jobId, index)[0],
        tokenAddress: tx.request.collectionAddress ?? "",
        chain: getPrismaChainName(),
        price:
          nanomina > 0 && Number.isSafeInteger(nanomina)
            ? BigInt(nanomina)
            : undefined,
        memo: tx.request.memo,
        jobId,
      });
    } catch (error) {
      log.error("recordNftActivities", { error, jobId });
    }
}
