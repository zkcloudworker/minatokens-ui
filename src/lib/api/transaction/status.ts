import "server-only";
import { checkZkappTransaction } from "o1js";
import { initBlockchain } from "@silvana-one/mina-utils";
import {
  TransactionStatus,
  TransactionStatusParams,
  TxStatus,
} from "@silvana-one/api";
import { ApiName, ApiResponse } from "../api-types";
import { confirmActivity } from "@/lib/activity";
import { blockberryUrl } from "@/lib/blockberry";
import { getChain } from "@/lib/chain";
import { isTxHash } from "@/lib/validate";
const chain = getChain();
const BLOCKBERRY_API = process.env.BLOCKBERRY_API;

export async function getTransactionStatus(props: {
  params: TransactionStatusParams;
  name: ApiName;
  apiKeyAddress: string;
}): Promise<ApiResponse<TransactionStatus>> {
  const { params, name, apiKeyAddress } = props;
  const { hash } = params;
  try {
    if (!isTxHash(hash)) {
      return {
        status: 400,
        json: { error: "Invalid hash" },
      };
    }
    if (!BLOCKBERRY_API) {
      console.error("BLOCKBERRY_API is undefined");
      return {
        status: 500,
        json: { error: "BLOCKBERRY_API is undefined" },
      };
    }
    const options = {
      method: "GET",
      headers: {
        accept: "application/json",
        "x-api-key": BLOCKBERRY_API,
      },
    };
    let pending: TransactionStatus | undefined;
    try {
      const response = await fetch(
        blockberryUrl(`zkapps/txs/${hash}`),
        options
      );
      if (response.ok) {
        const result = (await response.json()) as TxStatus;
        //console.log("blockberry result", result);
        // For a transaction that it does not know yet, Blockberry answers 200
        // with empty fields. The node is asked below in that case.
        const status = result.txStatus;
        if (
          status === "pending" ||
          status === "applied" ||
          status === "failed"
        ) {
          const json: TransactionStatus = { hash, status, details: result };
          // Blockberry can be minutes behind the node, so the node is asked below
          // before "pending" is answered.
          if (status === "pending") pending = json;
          else {
            if (status === "applied") await confirmActivity({ txHash: hash });
            return { status: 200, json };
          }
        } else if (status)
          console.error("getTransactionStatus: invalid status", {
            hash,
            status,
          });
      }
      // console.log("blockberry error", {
      //   status: response.status,
      //   text: response.statusText,
      //   json: await response.json(),
      // });
    } catch (error: any) {
      //console.error("blockberry catch", error);
    }

    await initBlockchain({ chain });
    try {
      const txStatus = await checkZkappTransaction(hash);
      if (txStatus?.success === true) {
        await confirmActivity({ txHash: hash });
        return {
          status: 200,
          json: {
            hash,
            status: "applied",
          },
        };
      } else if (txStatus.failureReason) {
        return {
          status: 200,
          json: {
            hash,
            status: "failed",
            error: JSON.stringify({ failureReason: txStatus.failureReason }),
          },
        };
      }
    } catch (error: any) {}

    return { status: 200, json: pending ?? { hash, status: "unknown" } };
  } catch (error: any) {
    console.error("getTransactionStatus catch", error);
    return {
      status: 500,
      json: {
        error: error?.message ?? (error ? String(error) : "unknown error"),
      },
    };
  }
}
