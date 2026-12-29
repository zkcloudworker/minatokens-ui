import "server-only";
import { assertContractState, tokenVerificationKeys } from "@silvana-one/abi";
import { type Field, Mina, PublicKey, TokenId } from "o1js";
import { initBlockchain, fetchMinaAccount } from "@silvana-one/mina-utils";
import {
  TokenState,
  TokenInfoRequestParams,
  BalanceRequestParams,
  BalanceResponse,
  NonceRequestParams,
  NonceResponse,
} from "@silvana-one/api";
import { ApiName, ApiResponse } from "../api-types";
import {
  FungibleTokenOfferContract,
  FungibleTokenBidContract,
} from "@silvana-one/token";
import { checkAddress } from "../utils/address";
import { getAccountNonce } from "@/lib/nonce";
import { getTokenState as getTokenStateInternal } from "@/tokens/lib/state";
import {
  OfferInfo,
  writeOffer,
  getOffer,
  BidInfo,
  writeBid,
  getBid,
  getNewOrders,
} from "../../trade";
import { debug } from "@/lib/debug";
import { log as logtail } from "@/lib/server-log";
import { getChain } from "@/lib/chain";
import { readContract } from "@/lib/transaction-lock";
const chain = getChain();
const log = logtail.with({
  service: "token-info",
  chain,
});
const DEBUG = debug();

function formatBalanceInternal(num: number): string {
  const fixed = num.toFixed(2);
  return fixed.endsWith(".00") ? fixed.slice(0, -3) : fixed;
}

export async function balance(props: {
  params: BalanceRequestParams;
  name: ApiName;
  apiKeyAddress: string;
}): Promise<ApiResponse<BalanceResponse>> {
  const { params, name, apiKeyAddress } = props;
  const { tokenAddress, address } = params;

  try {
    await initBlockchain({ chain });

    if (!address || !checkAddress(address)) {
      return {
        status: 400,
        json: { error: "Invalid address" },
      };
    }

    if (tokenAddress && !checkAddress(tokenAddress)) {
      return {
        status: 400,
        json: { error: "Invalid token address" },
      };
    }

    const tokenContractPublicKey = tokenAddress
      ? PublicKey.fromBase58(tokenAddress)
      : undefined;
    const publicKey = PublicKey.fromBase58(address);
    const tokenIdDerived = tokenContractPublicKey
      ? TokenId.derive(tokenContractPublicKey)
      : undefined;

    if (
      tokenIdDerived &&
      params.tokenId &&
      TokenId.toBase58(tokenIdDerived) !== params.tokenId
    ) {
      return {
        status: 400,
        json: { error: "TokenId does not match tokenAddress" },
      };
    }
    const tokenId =
      tokenIdDerived ??
      (params.tokenId ? TokenId.fromBase58(params.tokenId) : undefined);

    try {
      await fetchMinaAccount({
        publicKey,
        tokenId,
        force: false,
      });
      return {
        status: 200,
        json: {
          tokenAddress,
          address,
          tokenId: tokenId ? TokenId.toBase58(tokenId) : undefined,
          balance: Mina.hasAccount(publicKey, tokenId)
            ? Number(Mina.getAccount(publicKey, tokenId).balance.toBigInt())
            : undefined,
          hasAccount: Mina.hasAccount(publicKey, tokenId),
        },
      };
    } catch (error) {
      log.error("Cannot fetch account balance", { params, error });
      return {
        status: 200,
        json: {
          tokenAddress,
          address,
          tokenId: tokenId ? TokenId.toBase58(tokenId) : undefined,
          balance: undefined,
          hasAccount: false,
        },
      };
    }
  } catch (error) {
    log.error("balance catch", { params, error });
    return {
      status: 500,
      json: { error: "Failed to get balance" },
    };
  }
}

export async function nonce(props: {
  params: NonceRequestParams;
  name: ApiName;
  apiKeyAddress: string;
}): Promise<ApiResponse<NonceResponse>> {
  // return {
  //   status: 500,
  //   json: { error: "Please decrease nonce" },
  // };
  const { params, name, apiKeyAddress } = props;
  const { address } = params;

  try {
    if (!address || !checkAddress(address)) {
      return {
        status: 400,
        json: { error: "Invalid address" },
      };
    }

    const nonce = await getAccountNonce(address);
    if (nonce) {
      return {
        status: 200,
        json: { nonce, address, hasAccount: true },
      };
    } else {
      return {
        status: 200,
        json: { nonce: undefined, address, hasAccount: false },
      };
    }
  } catch (error) {
    log.error("nonce catch", { params, error });
    return {
      status: 500,
      json: { error: "Failed to get nonce" },
    };
  }
}

export interface AccountBalance {
  name?: string;
  address: string;
  balance?: number;
  balanceDiff?: number;
  tokenBalance?: number;
  tokenBalanceDiff?: number;
  balanceString?: string;
  tokenBalanceString?: string;
}

export async function getBalances({
  accounts,
  tokenId,
  tokenAddress,
}: {
  accounts: AccountBalance[];
  tokenId?: string;
  tokenAddress: string;
}) {
  for (const account of accounts) {
    const b = await balance({
      params: { address: account.address },
      name: "info:balance",
      apiKeyAddress: "",
    });
    const tb = await balance({
      params: { address: account.address, tokenAddress, tokenId },
      name: "info:balance",
      apiKeyAddress: "",
    });
    if (
      (b.status === 200 && account.balance !== b.json.balance) ||
      (tb.status === 200 && account.tokenBalance !== tb.json.balance)
    ) {
      const newB = b.status === 200 ? b.json.balance ?? undefined : undefined;
      const newTB =
        tb.status === 200 ? tb.json.balance ?? undefined : undefined;
      account.balanceDiff =
        account.balance && newB ? newB - account.balance : newB;
      account.tokenBalanceDiff =
        tb !== undefined
          ? account.tokenBalance && newTB
            ? newTB - account.tokenBalance
            : newTB
          : 0;
      account.balanceString = newB
        ? `Balance of ${account.address}: ${formatBalanceInternal(
            newB / 1_000_000_000
          )} MINA ${
            account.balanceDiff
              ? "(" +
                (account.balanceDiff >= 0 ? "+" : "") +
                formatBalanceInternal(account.balanceDiff / 1_000_000_000) +
                ")"
              : ""
          }`
        : undefined;

      account.tokenBalanceString = `Balance of ${account.address}: ${
        newTB ? formatBalanceInternal(newTB / 1_000_000_000) : 0
      } tokens ${
        account.tokenBalanceDiff
          ? "(" +
            (account.tokenBalanceDiff >= 0 ? "+" : "") +
            formatBalanceInternal(account.tokenBalanceDiff / 1_000_000_000) +
            ")"
          : ""
      }`;
      account.balance = newB;
      account.tokenBalance = newTB;
    }
  }
  return accounts;
}

export interface OfferInfoRequest {
  tokenAddress: string;
  offerAddress: string;
}

export interface BidInfoRequest {
  tokenAddress: string;
  bidAddress: string;
}

export async function offerInfo(
  params: OfferInfoRequest
): Promise<ApiResponse<OfferInfo>> {
  const { tokenAddress, offerAddress } = params;

  try {
    await initBlockchain({ chain });

    if (!offerAddress || !checkAddress(offerAddress)) {
      return {
        status: 400,
        json: { error: "Invalid offer address" },
      };
    }

    if (!tokenAddress || !checkAddress(tokenAddress)) {
      return {
        status: 400,
        json: { error: "Invalid token address" },
      };
    }

    const tokenContractPublicKey = PublicKey.fromBase58(tokenAddress);
    const offerPublicKey = PublicKey.fromBase58(offerAddress);
    const tokenId = TokenId.derive(tokenContractPublicKey);
    const offerInfo = await getOffer({ tokenAddress, offerAddress });

    await fetchMinaAccount({
      publicKey: offerPublicKey,
      tokenId,
      force: false,
    });
    if (!Mina.hasAccount(offerPublicKey, tokenId)) {
      if (
        offerInfo?.createdAt &&
        offerInfo.createdAt.getTime() < Date.now() - 1000 * 60 * 60 * 3
      ) {
        await writeOffer({
          tokenAddress,
          offerAddress,
          amount: 0,
          price: 0,
          ownerAddress: "",
        });
      }

      return {
        status: 400,
        json: { error: "Offer account not found" },
      };
    }
    if (!isTradeContract("FungibleTokenOfferContract", offerPublicKey, tokenId))
      return {
        status: 400,
        json: { error: "This is not an offer contract" },
      };
    const offer = new FungibleTokenOfferContract(offerPublicKey, tokenId);
    const { price, amount, ownerAddress } = await readContract(() => ({
      price: Number(offer.price.get().toBigInt()),
      amount: Number(
        Mina.getAccount(offerPublicKey, tokenId).balance.toBigInt()
      ),
      ownerAddress: offer.seller.get().toBase58(),
    }));

    if (
      offerInfo === null ||
      amount !== Number(offerInfo?.amount) ||
      price !== Number(offerInfo?.price) ||
      ownerAddress !== offerInfo?.ownerAddress
    ) {
      await writeOffer({
        tokenAddress,
        offerAddress,
        amount,
        price,
        ownerAddress,
      });
    }

    return {
      status: 200,
      json: {
        tokenAddress,
        offerAddress,
        ownerAddress,
        amount,
        price,
      },
    };
  } catch (error) {
    log.error("Cannot fetch offer info", { params, error });
    return {
      status: 500,
      json: { error: "Failed to get offer info" },
    };
  }
}

export async function bidInfo(
  params: BidInfoRequest
): Promise<ApiResponse<BidInfo>> {
  const { tokenAddress, bidAddress } = params;

  try {
    await initBlockchain({ chain });

    if (!bidAddress || !checkAddress(bidAddress)) {
      return {
        status: 400,
        json: { error: "Invalid bid address" },
      };
    }

    if (!tokenAddress || !checkAddress(tokenAddress)) {
      return {
        status: 400,
        json: { error: "Invalid token address" },
      };
    }

    const tokenContractPublicKey = PublicKey.fromBase58(tokenAddress);
    const bidPublicKey = PublicKey.fromBase58(bidAddress);
    const tokenId = TokenId.derive(tokenContractPublicKey);
    const bidInfo = await getBid({ tokenAddress, bidAddress });

    await fetchMinaAccount({
      publicKey: bidPublicKey,
      force: false,
    });
    if (!Mina.hasAccount(bidPublicKey)) {
      if (
        bidInfo?.createdAt &&
        bidInfo.createdAt.getTime() < Date.now() - 1000 * 60 * 60 * 3
      ) {
        await writeBid({
          tokenAddress,
          bidAddress,
          amount: 0,
          price: 0,
          ownerAddress: "",
        });
      }
      return {
        status: 400,
        json: { error: "Bid account not found" },
      };
    }
    if (!isTradeContract("FungibleTokenBidContract", bidPublicKey))
      return {
        status: 400,
        json: { error: "This is not a bid contract" },
      };
    const bid = new FungibleTokenBidContract(bidPublicKey);
    const { token, price, amount, ownerAddress } = await readContract(() => ({
      token: bid.token.get().toBase58(),
      price: Number(bid.price.get().toBigInt()),
      amount: Number(Mina.getAccount(bidPublicKey).balance.toBigInt()),
      ownerAddress: bid.buyer.get().toBase58(),
    }));
    if (token !== tokenAddress)
      return {
        status: 400,
        json: { error: "This bid is for another token" },
      };

    if (
      bidInfo === null ||
      amount !== Number(bidInfo?.amount) ||
      price !== Number(bidInfo?.price) ||
      ownerAddress !== bidInfo?.ownerAddress
    ) {
      await writeBid({
        tokenAddress,
        bidAddress,
        amount,
        price,
        ownerAddress,
      });
    }

    return {
      status: 200,
      json: {
        tokenAddress,
        bidAddress,
        ownerAddress,
        amount,
        price,
      },
    };
  } catch (error) {
    log.error("Cannot fetch bid info", { params, error });
    return {
      status: 500,
      json: { error: "Failed to get bid info" },
    };
  }
}

/** Everybody can write any state, so only accounts with the code of our contracts are orders. */
function isTradeContract(
  name: "FungibleTokenOfferContract" | "FungibleTokenBidContract",
  address: PublicKey,
  tokenId?: Field
): boolean {
  const { vk } =
    tokenVerificationKeys[chain === "mina:mainnet" ? "mainnet" : "devnet"];
  const { zkapp } = Mina.getAccount(address, tokenId);
  if (zkapp?.verificationKey?.hash.toJSON() !== vk[name].hash) return false;
  assertContractState(name, zkapp.appState);
  return true;
}

/** Reads the new offers and bids of the token from the blockchain. */
export async function refreshNewOrders(tokenAddress: string): Promise<void> {
  const { offers, bids } = await getNewOrders(tokenAddress);
  for (const { offerAddress } of offers)
    await offerInfo({ tokenAddress, offerAddress });
  for (const { bidAddress } of bids) await bidInfo({ tokenAddress, bidAddress });
}

export async function getTokenState(props: {
  params: TokenInfoRequestParams;
  name: ApiName;
  apiKeyAddress: string;
}): Promise<ApiResponse<TokenState>> {
  const { params, name, apiKeyAddress } = props;
  const { tokenAddress } = params;
  try {
    await initBlockchain({ chain });
    if (!checkAddress(tokenAddress)) {
      return {
        status: 400,
        json: { error: "Invalid token address" },
      };
    }
    const result = await getTokenStateInternal({
      tokenAddress,
    });

    if (result.success) {
      return {
        status: 200,
        json: result.tokenState,
      };
    } else {
      return {
        status: 400,
        json: { error: result.error },
      };
    }
  } catch (error: any) {
    log.error("getTokenState catch", { error });
    return {
      status: 503,
      json: {
        error:
          "getTokenState error:" +
          (error?.message ?? (error ? String(error) : "unknown error")),
      },
    };
  }
}
