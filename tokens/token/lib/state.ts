import "server-only";
import { fetchMinaAccount, initBlockchain } from "@silvana-one/mina-utils";
import {
  FungibleToken,
  FungibleTokenBondingCurveAdmin,
  BondingCurveParams,
} from "@silvana-one/token";
import { assertContractState, tokenVerificationKeys } from "@silvana-one/abi";
import { Mina, PublicKey, Bool, TokenId } from "o1js";
import { pickTokenInfo } from "./info";
import { TokenState, DeployedTokenInfo, TokenInfo } from "./token";
import {
  arweaveRawUrl,
  normalizeArweaveUrl,
  normalizeTokenInfoUrls,
} from "@/lib/arweave-url";
import { algoliaGetToken, algoliaWriteToken } from "@/lib/algolia";
import { getChain } from "@/lib/chain";
import { debug } from "@/lib/debug";
import { fetchPublicText } from "@/lib/fetch-public";
import { fromUnits } from "@/lib/units";
import { log as logtail } from "@/lib/server-log";
import { readContract } from "@/lib/transaction-lock";
const chain = getChain();
const log = logtail.with({
  chain,
  service: "state",
});
const DEBUG = debug();

/** Reads the token from the blockchain and updates the search if something has changed. */
export async function getTokenState(params: { tokenAddress: string }): Promise<
  | {
      success: true;
      tokenState: TokenState;
      info: DeployedTokenInfo;
      isStateUpdated: boolean;
    }
  | {
      success: false;
      error: string;
    }
> {
  const { tokenAddress } = params;
  const result = await readTokenState({ tokenAddress });
  if (!result.success) return result;
  try {
    const { isStateUpdated, info } = await updateTokenInfo({
      tokenAddress,
      tokenState: result.tokenState,
    });
    return {
      success: true,
      tokenState: normalizeTokenInfoUrls(result.tokenState),
      isStateUpdated,
      info: normalizeTokenInfoUrls(info),
    };
  } catch (error: any) {
    log.error("getTokenState: catch", { error });
    return {
      success: false,
      error: "getTokenState catch:" + (error?.message ?? String(error)),
    };
  }
}

/** Reads the token from the blockchain. */
export async function readTokenState(params: { tokenAddress: string }): Promise<
  | { success: true; tokenState: TokenState }
  | { success: false; error: string }
> {
  const { tokenAddress } = params;
  try {
    await initBlockchain({ chain });
    const tokenContractPublicKey = PublicKey.fromBase58(tokenAddress);
    const tokenContract = new FungibleToken(tokenContractPublicKey);

    await fetchMinaAccount({ publicKey: tokenContractPublicKey, force: false });
    if (!Mina.hasAccount(tokenContractPublicKey)) {
      if (DEBUG)
        console.error("getTokenState: Token contract account not found", {
          tokenAddress,
        });
      return { success: false, error: "Token contract account not found" };
    }
    const tokenId = tokenContract.deriveTokenId();
    await fetchMinaAccount({
      publicKey: tokenContractPublicKey,
      tokenId,
      force: false,
    });
    if (!Mina.hasAccount(tokenContractPublicKey, tokenId)) {
      console.error(
        "getTokenState: Token contract totalSupply account not found",
        {
          tokenAddress,
        }
      );
      return {
        success: false,
        error: "Token contract totalSupply account not found",
      };
    }

    const { adminContractPublicKey, decimals, isPaused } = await readContract(
      () => ({
        adminContractPublicKey: tokenContract.admin.get(),
        decimals: tokenContract.decimals.get().toNumber(),
        isPaused: (tokenContract.paused.get() as Bool).toBoolean(),
      })
    );
    const totalSupply = fromUnits(
      Mina.getBalance(tokenContractPublicKey, tokenId).toBigInt(),
      decimals
    );
    const account = Mina.getAccount(tokenContractPublicKey);
    assertContractState("FungibleToken", account.zkapp?.appState);
    const tokenSymbol = account.tokenSymbol;
    const uri = account.zkapp?.zkappUri;

    if (uri === undefined) {
      console.error("getTokenState: Token uri not found", {
        tokenAddress,
      });
      return {
        success: false,
        error: "Token uri not found",
      };
    }
    const verificationKeyHash = account.zkapp?.verificationKey?.hash.toJSON();
    if (verificationKeyHash === undefined) {
      console.error("getTokenState: Token verification key hash not found", {
        tokenAddress,
      });
      log.error("getTokenState: Token verification key hash not found", {
        tokenAddress,
      });
      return {
        success: false,
        error: "Token verification key hash not found",
      };
    }
    const versionData = account.zkapp?.zkappVersion;
    if (versionData === undefined) {
      console.error("getTokenState: Token contract version not found", {
        tokenAddress,
      });
      return {
        success: false,
        error: "Token contract version not found",
      };
    }
    const version = Number(versionData.toBigint());

    await fetchMinaAccount({ publicKey: adminContractPublicKey, force: false });
    if (!Mina.hasAccount(adminContractPublicKey)) {
      console.error("getTokenState: Admin contract account not found", {
        tokenAddress,
      });
      return {
        success: false,
        error: "Admin contract account not found",
      };
    }

    const adminContract = Mina.getAccount(adminContractPublicKey);
    const adminTokenSymbol = adminContract.tokenSymbol;
    const adminUri = adminContract.zkapp?.zkappUri;

    const adminVerificationKeyHash =
      adminContract.zkapp?.verificationKey?.hash.toJSON();
    if (adminVerificationKeyHash === undefined) {
      log.error(
        "getTokenState: Admin contract verification key hash not found",
        {
          adminContractPublicKey: adminContractPublicKey.toBase58(),
        }
      );

      return {
        success: false,
        error: "Admin contract verification key hash not found",
      };
    }
    const vk =
      tokenVerificationKeys[chain === "mina:mainnet" ? "mainnet" : "devnet"]
        .vk;
    let adminType = "unknown" as
      | "standard"
      | "advanced"
      | "bondingCurve"
      | "unknown";
    if (adminVerificationKeyHash === vk.FungibleTokenAdmin.hash) {
      adminType = "standard";
    } else if (
      adminVerificationKeyHash === vk.FungibleTokenAdvancedAdmin.hash
    ) {
      adminType = "advanced";
    } else if (
      adminVerificationKeyHash === vk.FungibleTokenBondingCurveAdmin.hash
    ) {
      adminType = "bondingCurve";
    }
    if (adminType !== "unknown")
      assertContractState(
        {
          standard: "FungibleTokenAdmin",
          advanced: "FungibleTokenAdvancedAdmin",
          bondingCurve: "FungibleTokenBondingCurveAdmin",
        }[adminType],
        adminContract.zkapp?.appState
      );
    const prices =
      adminType === "bondingCurve"
        ? await getPrice(adminContractPublicKey)
        : undefined;
    const adminVersionData = adminContract.zkapp?.zkappVersion;
    if (adminVersionData === undefined) {
      console.error("getTokenState: Admin contract version not found", {
        adminContractPublicKey: adminContractPublicKey.toBase58(),
      });
      return {
        success: false,
        error: "Admin contract version not found",
      };
    }
    const adminVersion = Number(adminVersionData.toBigint());
    const adminAddress0 = adminContract.zkapp?.appState[0];
    const adminAddress1 = adminContract.zkapp?.appState[1];
    if (adminAddress0 === undefined || adminAddress1 === undefined) {
      console.error("Cannot fetch admin address from admin contract");
      return {
        success: false,
        error: "Cannot fetch admin address from admin contract",
      };
    }
    const adminAddress = PublicKey.fromFields([adminAddress0, adminAddress1]);
    let adminTokenBalance = 0;
    try {
      await fetchMinaAccount({
        publicKey: adminAddress,
        tokenId,
        force: false,
      });
      adminTokenBalance = Number(
        Mina.getBalance(adminAddress, tokenId).toBigInt()
      );
    } catch (error) {
      // console.log("getTokenState: Cannot fetch admin token balance", {
      //   adminAddress: adminAddress.toBase58(),
      // });
    }

    const tokenState: TokenState = {
      tokenAddress: tokenContractPublicKey.toBase58(),
      tokenId: TokenId.toBase58(tokenId),
      adminContractAddress: adminContractPublicKey.toBase58(),
      adminAddress: adminAddress.toBase58(),
      adminTokenBalance,
      totalSupply,
      isPaused,
      decimals,
      tokenSymbol,
      verificationKeyHash,
      uri,
      version,
      adminTokenSymbol,
      adminUri: adminUri ?? "",
      adminVerificationKeyHash,
      adminVersion,
      adminType,
      mintPrice: prices?.mintPrice,
      redeemPrice: prices?.redeemPrice,
    };
    return { success: true, tokenState };
  } catch (error: any) {
    log.error("getTokenState: catch", { error });
    return {
      success: false,
      error: "getTokenState catch:" + (error?.message ?? String(error)),
    };
  }
}

async function updateTokenInfo(params: {
  tokenAddress: string;
  tokenState: TokenState;
}): Promise<{ isStateUpdated: boolean; info: DeployedTokenInfo }> {
  const { tokenAddress, tokenState } = params;
  let tokenInfo = await algoliaGetToken({ tokenAddress });
  let isStateUpdated = false;
  let needUpdateState = false;
  if (tokenInfo === undefined) {
    console.log("getTokenState: Token info not found", {
      tokenAddress,
    });
    tokenInfo = await restoreDeployedTokenInfo({ tokenState });
    needUpdateState = true;
  }

  if (
    needUpdateState ||
    tokenInfo.adminContractAddress !== tokenState.adminContractAddress ||
    tokenInfo.adminAddress !== tokenState.adminAddress ||
    tokenInfo.totalSupply !== tokenState.totalSupply ||
    tokenInfo.isPaused !== tokenState.isPaused ||
    tokenInfo.decimals !== tokenState.decimals ||
    tokenInfo.chain === undefined ||
    tokenInfo.created === undefined ||
    tokenInfo.updated === undefined ||
    tokenInfo.rating === undefined ||
    tokenInfo.status === undefined ||
    tokenInfo.tokenId !== tokenState.tokenId ||
    tokenInfo.adminType !== tokenState.adminType ||
    tokenInfo.mintPrice !== tokenState.mintPrice ||
    tokenInfo.redeemPrice !== tokenState.redeemPrice
  ) {
    console.log("getTokenState: Token info mismatch, updating the info", {
      tokenAddress,
      tokenInfo,
      tokenState,
    });
    tokenInfo.tokenId = tokenState.tokenId;
    tokenInfo.adminContractAddress = tokenState.adminContractAddress;
    tokenInfo.adminAddress = tokenState.adminAddress;
    tokenInfo.totalSupply = tokenState.totalSupply;
    tokenInfo.isPaused = tokenState.isPaused;
    tokenInfo.decimals = tokenState.decimals;
    tokenInfo.adminType = tokenState.adminType;
    tokenInfo.mintPrice = tokenState.mintPrice;
    tokenInfo.redeemPrice = tokenState.redeemPrice;
    tokenInfo.updated = Date.now();
    if (!tokenInfo.created) tokenInfo.created = tokenInfo.updated;
    if (!tokenInfo.chain) tokenInfo.chain = chain;
    if (tokenInfo.rating === undefined) tokenInfo.rating = 100;
    if (tokenInfo.status === undefined) tokenInfo.status = "created";
    console.log("Updating token info", { tokenInfo });
    await algoliaWriteToken({
      tokenAddress,
      info: tokenInfo,
    });
    isStateUpdated = true;
  }

  return { isStateUpdated, info: tokenInfo };
}

/*
export interface TokenInfo {
  symbol: string;
  name: string;
  description?: string;
  image?: string;
  twitter: string;
  discord: string;
  telegram: string;
  instagram: string;
  facebook: string;
  website: string;
  tokenContractCode?: string;
  adminContractsCode?: string[];
  data?: object;
  isMDA?: boolean;
  launchpad?: string;
}

export interface TokenState {
  tokenAddress: string;
  tokenId: string;
  adminContractAddress: string;
  adminAddress: string;
  adminTokenBalance: number;
  totalSupply: number;
  isPaused: boolean;
  decimals: number;
  tokenSymbol: string;
  verificationKeyHash: string;
  uri: string;
  version: number;
  adminTokenSymbol: string;
  adminUri: string;
  adminVerificationKeyHash: string;
  adminVersion: number;
}

export interface DeployedTokenInfo extends TokenInfo, TokenState {
  created: number;
  updated: number;
  chain: string;
  likes?: number;
}
*/
async function restoreDeployedTokenInfo(params: {
  tokenState: TokenState;
}): Promise<DeployedTokenInfo> {
  const { tokenState } = params;
  const time = Date.now();
  let info: TokenInfo = {
    symbol: tokenState.tokenSymbol,
    name: tokenState.tokenSymbol,
  };
  try {
    // Strip the now-broken `/filename.json` suffix before fetching the metadata.
    const uri = normalizeArweaveUrl(tokenState.uri);
    let json: unknown;
    let isImage = false;
    if (uri && typeof uri === "string") {
      let { contentType, text } = await fetchPublicText(uri);
      const rawUrl = arweaveRawUrl(uri);
      // Arweave shows a new file as empty for about half an hour. What is read here is saved for good.
      if (rawUrl && text === "" && !contentType.startsWith("image/"))
        ({ contentType, text } = await fetchPublicText(rawUrl));
      if (contentType.startsWith("image/")) isImage = true;
      else {
        try {
          json = JSON.parse(text);
        } catch {
          // an image as a data URI or as base64: PNG, JPG, GIF, BMP
          isImage = /^(data:image\/|iVBORw0KGgo|\/9j\/|R0lGOD|Qk)/.test(text);
        }
      }
      if (isImage) {
        info.image = uri;
      } else if (json) {
        info = { ...info, ...pickTokenInfo(json) };
      }
    }
  } catch (e) {
    log.error("restoreDeployedTokenInfo: catch", { error: e });
  }
  const deployedTokenInfo: DeployedTokenInfo = {
    ...info,
    ...tokenState,
    symbol: tokenState.tokenSymbol,
    name: info.name ?? tokenState.tokenSymbol,
    created: time,
    updated: time,
    chain,
    rating: 100,
  };
  // `...tokenState` carries the raw on-chain uri/adminUri — normalize them too.
  return normalizeTokenInfoUrls(deployedTokenInfo);
}

async function getPrice(adminAddress: PublicKey): Promise<{
  redeemPrice: number;
  mintPrice: number;
}> {
  const adminContract = new FungibleTokenBondingCurveAdmin(adminAddress);
  const tokenId = adminContract.deriveTokenId();
  await fetchMinaAccount({
    publicKey: adminAddress,
    tokenId,
  });
  const supply = Mina.getAccount(adminAddress, tokenId).balance.toBigInt();
  const balance = Mina.getAccount(adminAddress).balance.toBigInt();
  const redeemPrice =
    supply === 0n ? 10_000 : (balance * 1_000_000_000n) / supply;
  const mintPrice = 10_000 + Math.ceil(Number(supply) / 10_000_000_000);
  return {
    redeemPrice: (Number(redeemPrice) * 0.8) / 1_000_000_000,
    mintPrice: (Number(mintPrice) * 1.2) / 1_000_000_000,
  };
}
