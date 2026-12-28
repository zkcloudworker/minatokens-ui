import { getChain } from "./chain";

/** The name of the current chain in Blockberry addresses, for example "mina-devnet". */
export function blockberryNetwork(): "mina-mainnet" | "mina-devnet" {
  return getChain() === "mina:mainnet" ? "mina-mainnet" : "mina-devnet";
}

/** The address of a Blockberry endpoint on the current chain. */
export function blockberryUrl(path: string): string {
  return `https://api.blockberry.one/${blockberryNetwork()}/v1/${path}`;
}
