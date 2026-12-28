import "server-only";
import { initBlockchain } from "@silvana-one/mina-utils";
import { checkZkappTransaction } from "o1js";
import { getChain } from "./chain";
const chain = getChain();

/** Asks the Mina node whether the transaction is in one of the last blocks. */
export async function getTxStatusFast(params: {
  hash: string;
}): Promise<{ success: boolean; result?: boolean; error?: string }> {
  const { hash } = params;
  await initBlockchain({ chain });

  try {
    const txStatus = await checkZkappTransaction(hash);
    return {
      success: true,
      result: txStatus?.success ?? false,
    };
  } catch (error: any) {
    console.error(
      "getTxStatusFast error while getting tx status - catch",
      hash,
      error
    );
    return { success: false, error: error?.message ?? "Cannot get tx status" };
  }
}
