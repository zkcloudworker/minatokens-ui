import { Mainnet, Devnet, MinaNetwork } from "@silvana-one/api";

export type SupportedChain = "mina:mainnet" | "mina:devnet";

export function getChain(): SupportedChain {
  const chain = process.env.NEXT_PUBLIC_CHAIN;
  if (chain === undefined) throw new Error("NEXT_PUBLIC_CHAIN is undefined");
  if (chain !== "mina:devnet" && chain !== "mina:mainnet")
    throw new Error("NEXT_PUBLIC_CHAIN must be mina:devnet or mina:mainnet");
  return chain;
}

/**
 * Converts "mina:devnet" or "mina_devnet" to the name used in the database.
 * Returns undefined for chains that are not supported.
 */
export function convertToPrismaChain(
  chain: string | undefined
): "mina_mainnet" | "mina_devnet" | undefined {
  switch (chain) {
    case "mina:mainnet":
    case "mina_mainnet":
      return "mina_mainnet";
    case "mina:devnet":
    case "mina_devnet":
      return "mina_devnet";
    default:
      return undefined;
  }
}

export function getPrismaChainName(): "mina_mainnet" | "mina_devnet" {
  return getChain() === "mina:mainnet" ? "mina_mainnet" : "mina_devnet";
}

export function getAlgoliaChain(): "mainnet" | "devnet" {
  return getChain() === "mina:mainnet" ? "mainnet" : "devnet";
}

export function getLaunchpadUrl(): string {
  return getChain() === "mina:mainnet"
    ? "https://minatokens.com"
    : "https://devnet.minatokens.com";
}

export function getWallet(): string {
  const wallet = process.env.NEXT_PUBLIC_WALLET;
  if (wallet === undefined) throw new Error("NEXT_PUBLIC_WALLET is undefined");
  return wallet;
}

/** The wallet of nft-agent, it pays for the proofs of NFT transactions. Only for the server. */
export function getNftWallet(): string {
  const wallet = process.env.NFT_WALLET;
  if (!wallet) throw new Error("NFT_WALLET is undefined");
  return wallet;
}

export function getNetwork(): MinaNetwork {
  return getChain() === "mina:mainnet" ? Mainnet : Devnet;
}

export function explorerAccountUrl(): string {
  const network = getNetwork();
  const explorerAccountUrl = network.explorerAccountUrl;
  if (explorerAccountUrl === undefined)
    throw new Error("explorerAccountUrl is undefined");
  return explorerAccountUrl;
}

export function explorerTransactionUrl(): string {
  const network = getNetwork();
  const explorerTransactionUrl = network.explorerTransactionUrl;
  if (explorerTransactionUrl === undefined)
    throw new Error("explorerTransactionUrl is undefined");
  return explorerTransactionUrl;
}

export function explorerTokenUrl(): string {
  const network = getNetwork();
  const explorerTokenUrl = network.explorerTokenUrl;
  if (explorerTokenUrl === undefined)
    throw new Error("explorerTokenUrl is undefined");
  return explorerTokenUrl;
}

export function getSiteName(): string {
  return "MinaTokens";
}
