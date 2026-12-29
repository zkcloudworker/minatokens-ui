"use client";

import {
  airdropTransaction,
  proveTransactions,
  tokenTransaction,
} from "@/actions/transaction";
import type { DeployedTokenTransactionParams } from "@/lib/api/token/transaction";
import { setSender } from "@/lib/api/utils/token-params";
import { UpdateTimelineItemFunction, messages } from "./messages";
import { debug } from "@/lib/debug";
import { TokenAction } from "@/tokens/lib/token";
import { log } from "@/lib/log";
import {
  TokenAirdropTransactionParams,
  TokenBidTransactionParams,
  TokenOfferTransactionParams,
  TokenTransactionType,
} from "@silvana-one/api";
const DEBUG = debug();
export async function apiTokenTransaction(params: {
  symbol: string;
  updateTimelineItem: UpdateTimelineItemFunction;
  sender: string;
  nonce: number;
  groupId: string;
  action: Exclude<TokenTransactionType, "token:launch">;
  data: DeployedTokenTransactionParams | TokenAirdropTransactionParams;
}): Promise<{
  success: boolean;
  error?: string;
  jobId?: string;
  offerAddress?: string;
  bidAddress?: string;
  to?: string[];
}> {
  if (DEBUG) console.log(`token ${params.action}`, params);
  const { symbol, updateTimelineItem, nonce, groupId, action, data, sender } =
    params;
  const { txType } = data;
  if (
    txType !== action &&
    txType !== "token:offer:buy" &&
    txType !== "token:bid:sell"
  ) {
    updateTimelineItem({
      groupId,
      update: {
        lineId: "transactionTypeMismatch",
        content: `Transaction type mismatch. Expected ${action}, got ${txType}`,
        status: "error",
      },
    });
    return {
      success: false,
      error: "Transaction type mismatch",
    };
  }
  try {
    const mina = (window as any).mina;
    if (mina === undefined || mina?.isAuro !== true) {
      updateTimelineItem({
        groupId,
        update: {
          lineId: "noAuroWallet",
          content: `No Auro Wallet found. Please install Auro Wallet and try again.`,
          status: "error",
        },
      });
      return {
        success: false,
        error: "No Auro Wallet found",
      };
    }
    setSender(data, { sender, nonce });
    if (DEBUG) console.log("building transaction", data);

    const tx =
      txType === "token:airdrop"
        ? await airdropTransaction(data)
        : await tokenTransaction(data as DeployedTokenTransactionParams);

    if (tx.status !== 200) {
      updateTimelineItem({
        groupId,
        update: {
          lineId: "txError",
          content: tx.json.error ?? "Error while building transaction",
          status: "error",
        },
      });

      return {
        success: false,
        error: tx.json.error ?? "Error while building transaction",
      };
    }
    const payloads = "txs" in tx.json ? tx.json.txs : [tx.json];

    await sleep(1000);
    updateTimelineItem({
      groupId,
      update: {
        lineId: "txMint",
        content: `${
          action[0].toUpperCase() + action.slice(1)
        } transaction is built`,
        status: "success",
      },
    });

    let i = 0;
    const length = payloads.length;
    for (const payload of payloads) {
      i++;
      const lineId = length > 1 ? ` ${i}` : "";
      updateTimelineItem({
        groupId,
        update: {
          lineId: `txSigned${lineId}`,
          content: `Please sign the transaction${lineId}, setting the nonce to ${payload.nonce} in Auro Wallet advanced settings`,
          status: "waiting",
        },
      });

      const txResult = await mina?.sendTransaction(payload.walletPayload);
      if (DEBUG) console.log("Transaction result", txResult);
      payload.signedData = txResult?.signedData;
      payload.sendTransaction = false;
      if (payload.signedData === undefined) {
        if (DEBUG) console.log("No signed data");
        updateTimelineItem({
          groupId,
          update: {
            lineId: "noUserSignature",
            content: `No user signature received, ${action} transaction cancelled`,
            status: "error",
          },
        });
        log.error("tokenTransaction: No user signature", {
          sender: payload.sender,
        });
        return {
          success: false,
          error: "No user signature",
        };
      }

      updateTimelineItem({
        groupId,
        update: {
          lineId: `txSigned${lineId}`,
          content: `Transaction${lineId} is signed`,
          status: "success",
        },
      });
    }
    updateTimelineItem({
      groupId,
      update: messages.txProved,
    });

    const job = await proveTransactions(payloads);
    const jobId = job.status === 200 ? job.json.jobId : undefined;

    if (DEBUG) console.log("Sent transaction, jobId", jobId);
    if (jobId === undefined) {
      log.error("tokenTransaction: the proving job is not started", { job });
      updateTimelineItem({
        groupId,
        update: {
          lineId: "deployTransactionProveJobFailed",
          content: messages.deployTransactionProveJobFailed.content,
          status: "error",
        },
      });

      return {
        success: false,
        error: "The proving job is not started",
      };
    }

    const jobIdMessage = (
      <>
        <a
          href={`https://zkcloudworker.com/job/${jobId}`}
          className="text-accent hover:underline"
          target="_blank"
          rel="noopener noreferrer"
        >
          Proving
        </a>{" "}
        the transaction...
      </>
    );

    updateTimelineItem({
      groupId,
      update: {
        lineId: "txProved",
        content: jobIdMessage,
        status: "waiting",
      },
    });
    let offerAddress: string | undefined = undefined;
    let bidAddress: string | undefined = undefined;
    if (action === "token:offer:create") {
      offerAddress = (payloads[0].request as TokenOfferTransactionParams)
        .offerAddress;
    }
    if (action === "token:bid:create") {
      bidAddress = (payloads[0].request as TokenBidTransactionParams)
        .bidAddress;
    }

    const to: string[] = [];
    for (const payload of payloads) {
      if ("to" in payload.request && payload.request.to !== undefined)
        to.push(payload.request.to);
    }

    return {
      success: true,
      jobId,
      offerAddress,
      bidAddress,
      to,
    };
  } catch (error: any) {
    console.error("Error in mintToken", error);
    updateTimelineItem({
      groupId,
      update: {
        lineId: "error-api-catch",
        content: error?.message
          ? String(error?.message)
          : `Error while ${action}ing token`,
        status: "error",
      },
    });
    log.error("tokenTransaction: Error while minting token", { error });
    return {
      success: false,
      error: error?.message
        ? String(error?.message)
        : `Error while ${action}ing token`,
    };
  }
}

async function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
