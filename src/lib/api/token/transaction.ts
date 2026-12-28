import "server-only";
import { withoutPrivateKeys } from "@/lib/private-keys";
import {
  initBlockchain,
  accountBalanceMina,
  fetchMinaAccount,
  createTransactionPayloads,
} from "@silvana-one/mina-utils";
import { checkLimit } from "@/lib/limit";
import { PublicKey, UInt64, Mina, TokenId, PrivateKey } from "o1js";
import { buildTokenTransaction, TRANSACTION_FEE } from "@silvana-one/abi";
import {
  TokenTransaction,
  TokenTransactions,
  LaunchTokenStandardAdminParams,
  LaunchTokenAdvancedAdminParams,
  TokenAirdropTransactionParams,
  TokenTransferTransactionParams,
  TokenMintTransactionParams,
  TokenTransactionBaseParams,
  TokenTransactionParams,
  TokenTransactionType,
  TokenOfferTransactionParams,
  TokenBidTransactionParams,
} from "@silvana-one/api";
import { ApiName, ApiResponse } from "../api-types";
import { getTokenSymbolAndAdmin } from "../utils/symbol";
import { checkAddress, checkPrivateKey } from "../utils/address";
import {
  checkTokenAmounts,
  defaultMemo,
  removeCalculatedLimits,
  requiredMina,
} from "../utils/token-params";
import { accountExists } from "@/lib/account";
import { debug } from "@/lib/debug";
import { getWallet, getChain } from "@/lib/chain";
import { DEFAULT_FEE } from "@/lib/fee";
import { getAccountNonce } from "../../nonce";
import { fromUnits } from "@/lib/units";
import { log as logtail } from "@/lib/server-log";
const MAX_AIRDROP_RECIPIENTS = 100;
const chain = getChain();
const log = logtail.with({
  service: "api:token:transaction",
  chain,
});
const WALLET = getWallet();
const DEBUG = debug();

export type DeployedTokenTransactionParams = Exclude<
  TokenTransactionParams,
  | LaunchTokenStandardAdminParams
  | LaunchTokenAdvancedAdminParams
  | TokenAirdropTransactionParams
>;

export async function airdropTransaction(props: {
  params: TokenAirdropTransactionParams;
  name: ApiName;
  apiKeyAddress: string;
}): Promise<ApiResponse<TokenTransactions>> {
  const { params, name, apiKeyAddress } = props;
  if (!params.sender || !checkAddress(params.sender)) {
    return {
      status: 400,
      json: { error: "Invalid sender address" },
    };
  }

  if (
    "senderPrivateKey" in params &&
    params.senderPrivateKey &&
    !checkPrivateKey(params.senderPrivateKey)
  ) {
    return {
      status: 400,
      json: { error: "Invalid sender private key" },
    };
  }

  if (params.nonce && typeof params.nonce !== "number") {
    return {
      status: 400,
      json: { error: "Invalid nonce" },
    };
  }
  if (!params.tokenAddress || !checkAddress(params.tokenAddress)) {
    return {
      status: 400,
      json: { error: "Invalid token contract address" },
    };
  }

  if (!Array.isArray(params.recipients) || params.recipients.length === 0) {
    return {
      status: 400,
      json: { error: "Invalid recipients" },
    };
  }
  if (params.recipients.length > MAX_AIRDROP_RECIPIENTS) {
    return {
      status: 400,
      json: {
        error: `An airdrop can have at most ${MAX_AIRDROP_RECIPIENTS} recipients`,
      },
    };
  }
  for (const recipient of params.recipients) {
    const error = checkTokenAmounts("token:transfer", {
      amount: recipient?.amount,
    });
    if (error) return { status: 400, json: { error } };
  }

  await initBlockchain({ chain });
  const sender = PublicKey.fromBase58(params.sender);
  const tokenAddress = PublicKey.fromBase58(params.tokenAddress);
  const tokenId = TokenId.derive(tokenAddress);

  await fetchMinaAccount({
    publicKey: sender,
    force: false,
  });

  await fetchMinaAccount({
    publicKey: sender,
    tokenId,
    force: false,
  });
  if (!Mina.hasAccount(sender, tokenId)) {
    return {
      status: 400,
      json: {
        error: `Token account ${sender.toBase58()} not found, no tokens to transfer`,
      },
    };
  }
  const senderTokenBalance = Mina.getAccount(sender, tokenId).balance;
  const symbolResponse = await getTokenSymbolAndAdmin({
    tokenAddress: params.tokenAddress,
  });
  if (symbolResponse.status !== 200) {
    return symbolResponse;
  }
  const { tokenSymbol: symbol, decimals } = symbolResponse.json;

  const requiredBalance = params.recipients.reduce(
    (acc, recipient) => acc + recipient.amount,
    0
  );
  if (Number(senderTokenBalance.toBigInt()) < requiredBalance) {
    return {
      status: 400,
      json: {
        error: `Account ${sender.toBase58()} does not have enough tokens. Required: ${fromUnits(
          requiredBalance,
          decimals
        )}, available: ${fromUnits(senderTokenBalance.toBigInt(), decimals)}`,
      },
    };
  }
  let nonce = params.nonce ?? (await getAccountNonce(sender.toBase58()));
  if (nonce === undefined) {
    return {
      status: 400,
      json: {
        error: "Failed to get account nonce for sender " + sender.toBase58(),
      },
    };
  }
  if (DEBUG) console.log("nonce:", nonce);
  const txs: TokenTransaction[] = [];
  for (const recipient of params.recipients) {
    const to = recipient.address;
    if (!to || !checkAddress(to)) {
      return {
        status: 400,
        json: { error: "Invalid recipient address" },
      };
    }
    const amount = recipient.amount;
    if (recipient.memo && typeof recipient.memo !== "string") {
      return {
        status: 400,
        json: { error: "Invalid memo" },
      };
    }
    const memo =
      recipient.memo ??
      defaultMemo("airdrop", fromUnits(amount, decimals), symbol);
    const txParams: TokenTransferTransactionParams = {
      sender: sender.toBase58(),
      senderPrivateKey: params.senderPrivateKey,
      to,
      amount,
      memo,
      tokenAddress: params.tokenAddress,
      nonce: nonce++,
    };
    const transferTx = await tokenTransaction({
      params: txParams,
      name: "token:transfer",
      apiKeyAddress,
    });
    if (transferTx.status !== 200) {
      return transferTx;
    }
    txs.push(transferTx.json);
  }
  return {
    status: 200,
    json: { txs },
  };
}

export async function tokenTransaction(props: {
  params: DeployedTokenTransactionParams;
  name: ApiName;
  apiKeyAddress: string;
}): Promise<ApiResponse<TokenTransaction>> {
  try {
    const { name, params: txParams, apiKeyAddress } = props;
    const txType = name as Exclude<
      TokenTransactionType,
      "token:launch" | "token:airdrop"
    >;
    if (DEBUG) console.log("Token transaction", name, withoutPrivateKeys(txParams));
    if (DEBUG) console.log("chain", chain);
    await initBlockchain({ chain });

    if (!checkAddress(txParams.sender)) {
      return {
        status: 400,
        json: { error: "Invalid sender address" },
      };
    }

    if (txParams.nonce && typeof txParams.nonce !== "number") {
      return {
        status: 400,
        json: { error: "Invalid nonce" },
      };
    }

    const amountsError = checkTokenAmounts(txType, txParams);
    if (amountsError) {
      return {
        status: 400,
        json: { error: amountsError },
      };
    }
    removeCalculatedLimits(txParams);

    if (txParams.developerFee && typeof txParams.developerFee !== "number") {
      return {
        status: 400,
        json: { error: "Invalid developer fee" },
      };
    }

    if (!txParams.tokenAddress || !checkAddress(txParams.tokenAddress)) {
      return {
        status: 400,
        json: { error: "Invalid token contract address" },
      };
    }

    if (!txParams.sender || !checkAddress(txParams.sender)) {
      return {
        status: 400,
        json: { error: "Invalid sender address" },
      };
    }

    if (
      "senderPrivateKey" in txParams &&
      txParams.senderPrivateKey &&
      !checkPrivateKey(txParams.senderPrivateKey)
    ) {
      return {
        status: 400,
        json: { error: "Invalid sender private key" },
      };
    }

    if (!apiKeyAddress || !checkAddress(apiKeyAddress)) {
      return {
        status: 400,
        json: { error: "Invalid API key address" },
      };
    }

    if (txParams.developerFee && !(await accountExists(apiKeyAddress))) {
      return {
        status: 400,
        json: { error: "Developer address is not activated" },
      };
    }

    if ("to" in txParams && txParams.to && !checkAddress(txParams.to)) {
      return {
        status: 400,
        json: { error: "Invalid to address" },
      };
    }

    if (
      "offerAddress" in txParams &&
      txParams.offerAddress &&
      !checkAddress(txParams.offerAddress)
    ) {
      return {
        status: 400,
        json: { error: "Invalid offer address" },
      };
    }

    if (
      "bidAddress" in txParams &&
      txParams.bidAddress &&
      !checkAddress(txParams.bidAddress)
    ) {
      return {
        status: 400,
        json: { error: "Invalid bid address" },
      };
    }

    if (txType === "token:transfer" && (!("to" in txParams) || !txParams.to)) {
      return {
        status: 400,
        json: { error: "To address is required for transfer" },
      };
    }

    if (txType === "token:mint" && (!("to" in txParams) || !txParams.to)) {
      return {
        status: 400,
        json: { error: "To address is required for mint" },
      };
    }

    if (txParams.memo && typeof txParams.memo !== "string") {
      return {
        status: 400,
        json: { error: "Invalid memo" },
      };
    }

    if (
      txParams.memo &&
      typeof txParams.memo === "string" &&
      txParams.memo.length > 30
    ) {
      return {
        status: 400,
        json: { error: "Memo is too long" },
      };
    }

    const sender = PublicKey.fromBase58(txParams.sender);

    let limitCheck: Promise<{ passed: boolean; limit: number }> | undefined =
      undefined;
    if (
      chain === "mina:mainnet" &&
      "amount" in txParams &&
      "price" in txParams &&
      txParams.amount &&
      txParams.price
    ) {
      limitCheck = checkLimit({
        address: sender.toBase58(),
        amount: txParams.amount / 1_000_000_000,
        price: txParams.price / 1_000_000_000,
      });
    }

    const symbolResponse = await getTokenSymbolAndAdmin({
      tokenAddress: txParams.tokenAddress,
    });
    if (symbolResponse.status !== 200) {
      return symbolResponse;
    }

    const {
      tokenSymbol: symbol,
      adminContractAddress,
      decimals,
    } = symbolResponse.json;
    if (!checkAddress(adminContractAddress)) {
      return {
        status: 400,
        json: { error: "Invalid admin contract address" },
      };
    }

    const fee = txParams.fee ?? DEFAULT_FEE;
    txParams.fee = fee;
    const tokenAddress = PublicKey.fromBase58(txParams.tokenAddress);
    if (DEBUG) console.log("Contract", tokenAddress.toBase58());
    const adminContractPublicKey = PublicKey.fromBase58(adminContractAddress);
    if (DEBUG) console.log("Admin Contract", adminContractPublicKey.toBase58());
    const wallet = PublicKey.fromBase58(WALLET);

    const amount =
      "amount" in txParams && txParams.amount
        ? UInt64.from(txParams.amount)
        : UInt64.from(0);
    if (DEBUG) console.log("amount:", amount.toBigInt());

    const tokenId = TokenId.derive(tokenAddress);

    try {
      await fetchMinaAccount({
        publicKey: sender,
        force: false,
      });

      await fetchMinaAccount({
        publicKey: sender,
        tokenId,
        force: false,
      });
      if ("to" in txParams && txParams.to)
        await fetchMinaAccount({
          publicKey: PublicKey.fromBase58(txParams.to),
          tokenId,
          force: false,
        });
    } catch (error) {
      return {
        status: 400,
        json: { error: "Error fetching Mina accounts" },
      };
    }
    if (DEBUG) console.log("Fetching accounts done");

    if (!Mina.hasAccount(sender)) {
      return {
        status: 400,
        json: {
          error: `Account ${sender.toBase58()} not found. Please fund your account or try again later, after all the previous transactions are included in the block.`,
        },
      };
    }

    if (txType === "token:transfer" || txType === "token:offer:create") {
      if (!Mina.hasAccount(sender, tokenId)) {
        return {
          status: 400,
          json: {
            error: `Token account ${sender.toBase58()} not found, no tokens to transfer`,
          },
        };
      }
      const senderTokenBalance = Mina.getAccount(sender, tokenId).balance;
      if (senderTokenBalance.toBigInt() < amount.toBigInt()) {
        return {
          status: 400,
          json: {
            error: `Account ${sender.toBase58()} does not have enough tokens. Required: ${fromUnits(
              amount.toBigInt(),
              decimals
            )} ${symbol}, available: ${fromUnits(
              senderTokenBalance.toBigInt(),
              decimals
            )} ${symbol}`,
          },
        };
      }
    }

    const balance = await accountBalanceMina(sender);
    const isNewAccount =
      "to" in txParams && txParams.to
        ? Mina.hasAccount(PublicKey.fromBase58(txParams.to), tokenId) === false
        : false;
    const requiredBalance = requiredMina({
      provingFee: TRANSACTION_FEE,
      fee,
      newAccounts: isNewAccount ? 1 : 0,
    });
    if (requiredBalance > balance) {
      return {
        status: 400,
        json: {
          error: `Insufficient balance of the sender: ${balance} MINA. Required: ${requiredBalance} MINA`,
        },
      };
    }
    let offerPrivateKey: string | undefined =
      "offerPrivateKey" in txParams ? txParams.offerPrivateKey : undefined;
    let offerAddress: string | undefined =
      "offerAddress" in txParams ? txParams.offerAddress : undefined;
    if (txType === "token:offer:create") {
      if (!offerPrivateKey) {
        offerPrivateKey = PrivateKey.random().toBase58();
        offerAddress = PrivateKey.fromBase58(offerPrivateKey)
          .toPublicKey()
          .toBase58();
      }
      (txParams as TokenOfferTransactionParams).offerPrivateKey =
        offerPrivateKey;
      (txParams as TokenOfferTransactionParams).offerAddress = offerAddress;

      if (!offerAddress) {
        return {
          status: 400,
          json: { error: "Invalid offer address" },
        };
      }

      if (
        PrivateKey.fromBase58(offerPrivateKey).toPublicKey().toBase58() !==
        PublicKey.fromBase58(offerAddress).toBase58()
      )
        return {
          status: 400,
          json: { error: "Invalid offer private key" },
        };
    }

    let bidPrivateKey: string | undefined =
      "bidPrivateKey" in txParams ? txParams.bidPrivateKey : undefined;
    let bidAddress: string | undefined =
      "bidAddress" in txParams ? txParams.bidAddress : undefined;
    if (txType === "token:bid:create") {
      if (!bidPrivateKey) {
        bidPrivateKey = PrivateKey.random().toBase58();
        bidAddress = PrivateKey.fromBase58(bidPrivateKey)
          .toPublicKey()
          .toBase58();
      }
      (txParams as TokenBidTransactionParams).bidPrivateKey = bidPrivateKey;
      (txParams as TokenBidTransactionParams).bidAddress = bidAddress;

      if (!bidAddress) {
        return {
          status: 400,
          json: { error: "Invalid bid address" },
        };
      }

      if (
        PrivateKey.fromBase58(bidPrivateKey).toPublicKey().toBase58() !==
        PublicKey.fromBase58(bidAddress).toBase58()
      )
        return {
          status: 400,
          json: { error: "Invalid bid private key" },
        };
    }

    txParams.nonce =
      "nonce" in txParams && txParams.nonce
        ? txParams.nonce
        : await getAccountNonce(sender.toBase58());
    if (txParams.nonce === undefined) {
      return {
        status: 400,
        json: {
          error: "Failed to get account nonce for sender " + sender.toBase58(),
        },
      };
    }
    txParams.txType = txType;
    if (limitCheck) {
      const check = await limitCheck;
      if (!check.passed) {
        log.error("Transaction limit exceeded", {
          sender: sender.toBase58(),
          amount:
            "amount" in txParams && txParams.amount
              ? txParams.amount
              : undefined,
          price:
            "price" in txParams && txParams.price ? txParams.price : undefined,
          limit: check.limit,
          txType,
          args: withoutPrivateKeys(txParams),
          developerAddress: apiKeyAddress,
        });
        return {
          status: 400,
          json: {
            error: `For transactions above ${check.limit} MINA, you need to be whitelisted. Please contact support@minatokens.com to pass the KYC.`,
          },
        };
      }
    }

    if (DEBUG) console.log("building tx", withoutPrivateKeys(txParams));
    const { tx, request } = await buildTokenTransaction({
      chain,
      args: txParams,
      developerAddress: apiKeyAddress,
      provingKey: wallet.toBase58(),
      provingFee: TRANSACTION_FEE,
    });
    const signers: string[] = [];
    if (txType === "token:offer:create" && offerPrivateKey)
      signers.push(offerPrivateKey);

    if (txType === "token:bid:create" && bidPrivateKey)
      signers.push(bidPrivateKey);

    if ("senderPrivateKey" in txParams && txParams.senderPrivateKey)
      signers.push(txParams.senderPrivateKey);

    if (signers.length > 0)
      tx.sign(signers.map((s) => PrivateKey.fromBase58(s)));
    const payloads = createTransactionPayloads(tx);

    return {
      status: 200,
      json: {
        ...(payloads as any),
        symbol,
        request: {
          ...request,
          txType,
        } as TokenTransaction["request"],
      } satisfies TokenTransaction,
    };
  } catch (error) {
    return {
      status: 400,
      json: {
        error:
          error instanceof Error
            ? error.message
            : "Error building token transaction",
      },
    };
  }
}
