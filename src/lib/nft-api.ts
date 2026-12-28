import "server-only";
import { NftAPI } from "@silvana-one/mina-prover";
import type { NftTransaction } from "@silvana-one/api";
import { getChain } from "./chain";

const ZKCW_JWT = process.env.ZKCW_JWT;
const chain = getChain();

function getAPI(): NftAPI {
  if (ZKCW_JWT === undefined) throw new Error("ZKCW_JWT is undefined");
  return new NftAPI({
    jwt: ZKCW_JWT,
    chain,
    repo: process.env.ZKCW_NFT_REPO,
  });
}

export async function proveTransactions(
  params: NftTransaction[]
): Promise<string | undefined> {
  const api = getAPI();
  return api.proveTransactions(params);
}
