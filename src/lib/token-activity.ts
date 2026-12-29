import "server-only";
import { ActivityType } from "@prisma/client";
import { TokenTransaction, TokenTransactionType } from "@silvana-one/api";
import { recordActivity } from "./activity";
import { getPrismaChainName } from "./chain";
import { log as logtail } from "@/lib/server-log";

const log = logtail.with({ service: "token-activity" });

const ACTIVITY_TYPES: Partial<Record<TokenTransactionType, ActivityType>> = {
  "token:launch": "LAUNCH",
  "token:mint": "MINT",
  "token:transfer": "TRANSFER",
  "token:burn": "BURN",
  "token:redeem": "REDEEM",
  "token:offer:create": "OFFER_CREATE",
  "token:offer:buy": "OFFER_BUY",
  "token:offer:withdraw": "OFFER_WITHDRAW",
  "token:bid:create": "BID_CREATE",
  "token:bid:sell": "BID_SELL",
  "token:bid:withdraw": "BID_WITHDRAW",
  "token:admin:whitelist": "ADMIN_WHITELIST",
};

interface Request {
  txType: TokenTransactionType;
  tokenAddress?: string;
  adminContractAddress?: string;
  to?: string;
  amount?: number;
  price?: number;
  memo?: string;
  uri?: string;
  decimals?: number;
  offerAddress?: string;
  bidAddress?: string;
}

function units(value: number | undefined): bigint | undefined {
  return value !== undefined && Number.isSafeInteger(value)
    ? BigInt(value)
    : undefined;
}

function activityDetails(tx: TokenTransaction): Record<string, unknown> {
  const request = tx.request as unknown as Request;
  const { sender } = tx;
  const details = { tokenSymbol: tx.symbol, nonce: tx.nonce };
  switch (request.txType) {
    case "token:launch":
      return {
        ...details,
        adminContractAddress: request.adminContractAddress,
        decimals: request.decimals,
        uri: request.uri,
      };
    case "token:mint":
      return {
        ...details,
        recipientAddress: request.to,
        minterAddress: sender,
      };
    case "token:transfer":
      return {
        ...details,
        recipientAddress: request.to,
        fromAddress: sender,
        toAddress: request.to,
      };
    case "token:offer:buy":
      return {
        ...details,
        offerAddress: request.offerAddress,
        buyerAddress: sender,
      };
    case "token:bid:sell":
      return {
        ...details,
        bidAddress: request.bidAddress,
        sellerAddress: sender,
      };
    default:
      return {
        ...details,
        offerAddress: request.offerAddress,
        bidAddress: request.bidAddress,
      };
  }
}

/** The names of the rows of one transaction until its hash is known, see `setActivityTxHash`. */
export function pendingHashes(jobId: string, index: number): string[] {
  return [
    `pending-${jobId}-${index}`,
    `pending-${jobId}-recipient-${index}`,
    ...(index === 0 ? [`pending-${jobId}`, `pending-${jobId}-sender`] : []),
  ];
}

/**
 * Records the transactions of a proving job that was started from the site.
 * Several transfers in one job are an airdrop: one row for the sender and one
 * row for every recipient. Errors are only logged, the job is already running.
 */
export async function recordTokenActivities(params: {
  jobId: string;
  txs: TokenTransaction[];
}): Promise<void> {
  const { jobId, txs } = params;
  const chain = getPrismaChainName();
  try {
    const requests = txs.map((tx) => tx.request as unknown as Request);
    if (txs.length > 1 && requests.every((r) => r.txType === "token:transfer")) {
      const total = requests.reduce((sum, r) => sum + (units(r.amount) ?? 0n), 0n);
      const { sender, symbol, nonce } = txs[0];
      const tokenAddress = requests[0].tokenAddress ?? "";
      await recordActivity({
        userAddress: sender,
        txHash: `pending-${jobId}-sender`,
        activityType: "AIRDROP",
        tokenAddress,
        chain,
        activityData: {
          tokenSymbol: symbol,
          nonce,
          recipients: requests.map((r) => ({
            address: r.to ?? "",
            amount: units(r.amount) ?? 0n,
            memo: r.memo,
          })),
          totalAmount: total,
          recipientCount: requests.length,
        },
        amount: total,
        memo: `Airdrop to ${requests.length} recipients`,
        jobId,
      });
      for (const [index, request] of requests.entries())
        await recordActivity({
          userAddress: request.to ?? "",
          txHash: `pending-${jobId}-recipient-${index}`,
          activityType: "TRANSFER",
          tokenAddress,
          chain,
          activityData: {
            tokenSymbol: symbol,
            fromAddress: sender,
            toAddress: request.to ?? "",
            recipientAddress: request.to,
            airdropBatch: jobId,
            recipientIndex: index,
          },
          amount: units(request.amount),
          memo: request.memo,
          jobId,
        });
      return;
    }
    for (const [index, tx] of txs.entries()) {
      const request = requests[index];
      const activityType = ACTIVITY_TYPES[request.txType];
      if (!activityType) continue;
      await recordActivity({
        userAddress: tx.sender,
        txHash:
          txs.length > 1 ? `pending-${jobId}-${index}` : `pending-${jobId}`,
        activityType,
        tokenAddress: request.tokenAddress ?? "",
        chain,
        activityData: activityDetails(tx),
        amount: units(request.amount),
        price: units(request.price),
        memo: request.memo,
        jobId,
      });
    }
  } catch (error) {
    log.error("recordTokenActivities", { error, jobId });
  }
}
