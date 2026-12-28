import "server-only";
import { fetchMinaAccount, initBlockchain } from "@silvana-one/mina-utils";
import { Mina, PublicKey } from "o1js";
import { getChain } from "./chain";
const chain = getChain();

export async function accountExists(address: string): Promise<boolean> {
  try {
    await initBlockchain({ chain });
    const publicKey = PublicKey.fromBase58(address);
    await fetchMinaAccount({ publicKey, force: false });
    return Mina.hasAccount(publicKey);
  } catch (error) {
    return false;
  }
}
