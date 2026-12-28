import "server-only";
import {
  fetchMinaAccount,
  getAccountNonce as getNonceWithPending,
  initBlockchain,
} from "@silvana-one/mina-utils";
import { Mina, PublicKey } from "o1js";
import { getChain } from "./chain";
import { log as logtail } from "@/lib/server-log";
const chain = getChain();
const log = logtail.with({
  service: "nonce",
  chain,
});

/**
 * The nonce of the next transaction, with the transactions that wait in the mempool.
 * The Mina node is asked first; Blockberry is optional and only raises the result.
 */
export async function getAccountNonce(
  account: string
): Promise<number | undefined> {
  await initBlockchain({ chain });
  const publicKey = PublicKey.fromBase58(account);
  await fetchMinaAccount({ publicKey });
  if (!Mina.hasAccount(publicKey)) {
    log.error("getAccountNonce: account not found", { account });
    return undefined;
  }
  return getNonceWithPending({
    account,
    chain,
    blockBerryApiKey: process.env.BLOCKBERRY_API,
    verbose: false,
  });
}
