"use server";
import type {
  LaunchTokenBondingCurveAdminParams,
  LaunchTokenStandardAdminParams,
  TokenAirdropTransactionParams,
  TokenTransaction,
} from "@silvana-one/api";
import { checkLimits, isLimited, TOO_MANY_REQUESTS } from "@/lib/action-limit";
import { confirmActivity, updateActivityTxHash } from "@/lib/activity";
import { deployToken as deployTokenOnServer } from "@/lib/api/token/launch";
import {
  airdropTransaction as airdropOnServer,
  type DeployedTokenTransactionParams,
  tokenTransaction as tokenTransactionOnServer,
} from "@/lib/api/token/transaction";
import { prove } from "@/lib/api/transaction/prove";
import { sendTransaction } from "@/lib/send";
import { pendingHashes, recordTokenActivities } from "@/lib/token-activity";
import { getResult as getResultOnServer } from "@/lib/token-api";
import { getTxStatusFast as getTxStatusOnServer } from "@/lib/txstatus-fast";
import { isJobId, isTxHash, wholeNumber } from "@/lib/validate";

const tooManyRequests = {
  status: 429,
  json: { error: TOO_MANY_REQUESTS },
} as const;

const TRANSACTION_TYPES = [
  "token:mint",
  "token:redeem",
  "token:transfer",
  "token:burn",
  "token:offer:create",
  "token:offer:buy",
  "token:offer:withdraw",
  "token:bid:create",
  "token:bid:sell",
  "token:bid:withdraw",
] as const;

/** Builds the transaction that deploys a token. The user signs it in the wallet. */
export async function deployToken(
  params: LaunchTokenStandardAdminParams | LaunchTokenBondingCurveAdminParams
) {
  if (await isLimited("build")) return tooManyRequests;
  return deployTokenOnServer({
    params,
    name: "token:launch",
    apiKeyAddress: params?.sender,
  });
}

/** Builds a transaction with a token. The user signs it in the wallet. */
export async function tokenTransaction(params: DeployedTokenTransactionParams) {
  if (await isLimited("build")) return tooManyRequests;
  const name = TRANSACTION_TYPES.find((type) => type === params?.txType);
  if (!name)
    return { status: 400, json: { error: "Invalid transaction type" } } as const;
  return tokenTransactionOnServer({ params, name, apiKeyAddress: params.sender });
}

export async function airdropTransaction(
  params: TokenAirdropTransactionParams
) {
  if (await isLimited("build")) return tooManyRequests;
  return airdropOnServer({
    params,
    name: "token:airdrop",
    apiKeyAddress: params?.sender,
  });
}

/** Starts the proving of signed transactions and records them in the activity of the user. */
export async function proveTransactions(txs: TokenTransaction[]) {
  if (await isLimited("prove")) return tooManyRequests;
  if (
    !Array.isArray(txs) ||
    txs.length === 0 ||
    txs.length > 100 ||
    !txs.every((tx) => tx?.request?.txType?.startsWith("token:"))
  )
    return { status: 400, json: { error: "Invalid transactions" } } as const;
  const result = await prove({
    params: {
      txs: txs.map((tx) => ({
        tx: { ...tx, sendTransaction: false },
        signedData: tx.signedData ?? "",
      })),
    },
    name: "transaction:prove",
    apiKeyAddress: txs[0].sender,
  });
  if (result.status === 200)
    await recordTokenActivities({ jobId: result.json.jobId, txs });
  return result;
}

export async function getResult(jobId: string) {
  await checkLimits("read");
  if (!isJobId(jobId))
    return { success: false, error: "Invalid jobId", jobStatus: "failed" } as const;
  return getResultOnServer(jobId);
}

/** Sends a transaction of a finished proving job to the Mina node. */
export async function sendJobTransaction(params: {
  jobId: string;
  index: number;
}) {
  if (await isLimited("send"))
    return { success: false, status: "error", error: TOO_MANY_REQUESTS };
  const { jobId } = params;
  const index = wholeNumber(params.index, 0, 1000, 0);
  const job = isJobId(jobId) ? await getResultOnServer(jobId) : undefined;
  const tx = job?.success ? job.results?.[index]?.tx : undefined;
  if (!tx)
    return { success: false, status: "error", error: "Transaction not found" };
  const sent = await sendTransaction(tx);
  if (sent.success && sent.hash)
    await updateActivityTxHash({
      jobId,
      pendingHashes: pendingHashes(jobId, index),
      txHash: sent.hash,
    });
  return sent;
}

/** Tells whether the transaction is in a block, and confirms its activity if it is. */
export async function getTxStatusFast(params: { hash: string }) {
  if (await isLimited("read"))
    return { success: false, error: TOO_MANY_REQUESTS };
  const { hash } = params;
  if (!isTxHash(hash)) return { success: false, error: "Invalid hash" };
  const status = await getTxStatusOnServer({ hash });
  if (status.result === true) await confirmActivity({ txHash: hash });
  return status;
}
