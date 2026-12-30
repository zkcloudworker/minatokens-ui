"use client";
import { TokenActionForm } from "@/components/token/TokenActionForm";
import {
  MintAddress,
  TokenAction,
  TokenState,
  TokenActionData,
  TokenActionTransactionParams,
} from "@/tokens/lib/token";
import { TransactionTokenState, TokenActionFormData } from "@/context/action";
import { TimeLine } from "@/components/launch/TimeLine";
import { tokenAction } from "./lib/action";
import { debug } from "@/lib/debug";
import { mintPrices } from "@/lib/mint-price";
import { toChainPrice, toUnits } from "@/lib/units";
import { useTransactionStore } from "@/context/tx-provider";
import {
  TokenAirdropTransactionParams,
  TokenMintTransactionParams,
  TokenRedeemTransactionParams,
  TokenTransferTransactionParams,
  TokenOfferTransactionParams,
  TokenBidTransactionParams,
  TokenBurnTransactionParams,
} from "@silvana-one/api";
import { OrderbookTab } from "./Orderbook";

const DEBUG = debug();

const initialAddresses: MintAddress[] = [
  {
    amount: "",
    address: "",
  },
];

function initialTokenActionData(params: {
  tokenState: TokenState;
  tab: TokenAction;
  formData: TokenActionFormData;
}): TokenActionData {
  const { tokenState, tab, formData } = params;
  const { decimals } = tokenState;
  const txs: TokenActionTransactionParams[] = [];
  // a row that was added with "Add More" and left empty is not a transaction
  const rows = formData.addresses.filter(
    ({ address, amount }) => address !== "" || Number(amount) !== 0
  );

  switch (tab) {
    case "mint": {
      const prices = tokenState.mintPrice
        ? mintPrices(
            Math.round(Number(tokenState.mintPrice) * 1_000_000_000),
            rows.map(({ amount }) => Number(amount))
          )
        : [];
      txs.push(
        ...rows.map(
          (address, i) =>
            ({
              tokenAddress: tokenState.tokenAddress,
              sender: tokenState.adminAddress,
              txType: "token:mint",
              to: address.address,
              amount: toUnits(address.amount, decimals),
              price: prices[i],
            } as TokenMintTransactionParams)
        )
      );
      break;
    }

    case "redeem":
      txs.push({
        tokenAddress: tokenState.tokenAddress,
        sender: tokenState.adminAddress,
        txType: "token:redeem",
        amount: toUnits(formData.amount, decimals),
        price: tokenState.redeemPrice
          ? Math.round(Number(tokenState.redeemPrice) * 1_000_000_000)
          : undefined,
      } as TokenRedeemTransactionParams);
      break;

    case "burn":
      txs.push({
        tokenAddress: tokenState.tokenAddress,
        sender: tokenState.adminAddress,
        txType: "token:burn",
        amount: toUnits(formData.amount, decimals),
      } as TokenBurnTransactionParams);
      break;
    case "transfer":
      txs.push(
        ...rows.map(
          (address) =>
            ({
              tokenAddress: tokenState.tokenAddress,
              sender: tokenState.adminAddress,
              txType: "token:transfer",
              to: address.address,
              amount: toUnits(address.amount, decimals),
            } as TokenTransferTransactionParams)
        )
      );
      break;
    case "airdrop":
      txs.push({
        tokenAddress: tokenState.tokenAddress,
        sender: tokenState.adminAddress,
        txType: "token:airdrop",
        recipients: rows.map((address) => ({
          address: address.address,
          amount: toUnits(address.amount, decimals),
        })),
      } as TokenAirdropTransactionParams);
      break;
    case "offer":
      txs.push({
        tokenAddress: tokenState.tokenAddress,
        sender: tokenState.adminAddress,
        txType: "token:offer:create",
        amount: toUnits(formData.amount, decimals),
        price: toChainPrice(formData.price || 1, decimals),
      } as TokenOfferTransactionParams);
      break;
    case "bid":
      txs.push({
        tokenAddress: tokenState.tokenAddress,
        sender: tokenState.adminAddress,
        txType: "token:bid:create",
        amount: toUnits(formData.amount, decimals),
        price: toChainPrice(formData.price || 1, decimals),
      } as TokenBidTransactionParams);
      break;
  }
  return {
    symbol: tokenState.tokenSymbol,
    txs,
  };
}
export type TokenActionProps = {
  tokenAddress: string;
  tokenState: TokenState | undefined;
  symbol: string;
  decimals: number;
  tab: TokenAction;
  onBalanceUpdate: () => Promise<void>;
};

export function TokenActionComponent({
  tokenAddress,
  tokenState,
  symbol,
  decimals,
  tab,
  onBalanceUpdate,
}: TokenActionProps) {
  const { transactionStates, setTokenData, setFormData, setIsProcessing } =
    useTransactionStore((state) => state);

  const state: TransactionTokenState = transactionStates[tokenAddress]?.[
    tab
  ] ?? {
    tokenAddress,
    tab,
    timelineItems: [],
    isProcessing: false,
    formData: {
      addresses: initialAddresses,
    },
    statistics: {
      success: 0,
      error: 0,
      waiting: 0,
    },
    isErrorNow: false,
  };
  const isProcessing = state?.isProcessing || false;
  const timelineItems = state?.timelineItems || [];

  function onChange(formData: TokenActionFormData) {
    console.log("onChange", formData);
    setFormData({
      tokenAddress,
      tab,
      formData,
    });
  }

  function onClose() {
    setIsProcessing({
      tokenAddress,
      tab,
      isProcessing: false,
    });
  }

  async function onSubmit(formData: TokenActionFormData) {
    if (DEBUG) console.log("Processing form", formData);
    if (!tokenState) return;
    const tokenData = initialTokenActionData({
      tokenState,
      tab,
      formData,
    });
    const [first] = tokenData.txs;
    if (!first || ("recipients" in first && first.recipients.length === 0))
      return;
    setTokenData({
      tokenAddress,
      tab,
      tokenData,
      timelineItems: [],
      formData,
      isProcessing: true,
      statistics: {
        success: 0,
        error: 0,
        waiting: 0,
      },
      isErrorNow: false,
    });
    tokenAction({
      tokenState,
      tokenData,
      tab,
      onBalanceUpdate,
    });
  }

  async function onSubmitOrder(tokenData: TokenActionData) {
    if (DEBUG) console.log("Processing order", tokenData);
    if (!tokenState) return;
    setTokenData({
      tokenAddress,
      tab,
      tokenData,
      timelineItems: [],
      formData: {
        addresses: [],
      },
      isProcessing: true,
      statistics: {
        success: 0,
        error: 0,
        waiting: 0,
      },
      isErrorNow: false,
    });
    tokenAction({
      tokenState,
      tokenData,
      tab,
      onBalanceUpdate,
    });
  }

  return (
    <>
      {isProcessing && (
        <div className="container rounded-t-2lg rounded-b-2lg rounded-tl-none border border-jacarta-100 p-6 dark:border-jacarta-600">
          <TimeLine items={timelineItems} dark={true} onClose={onClose} />
        </div>
      )}
      {!isProcessing && tab !== "orderbook" && tab !== "withdraw" && (
        <div className="container rounded-t-2lg rounded-b-2lg rounded-tl-none border border-jacarta-100 p-6 dark:border-jacarta-600">
          <TokenActionForm
            key={"tokenAction-" + tokenAddress + "-" + tab}
            onSubmit={onSubmit}
            onChange={onChange}
            data={state.formData}
            buttonText={tab.slice(0, 1).toUpperCase() + tab.slice(1)}
            showPrice={tab === "offer" || tab === "bid"}
            showAmount={
              tab === "offer" ||
              tab === "bid" ||
              tab === "redeem" ||
              tab === "burn"
            }
            showAddMore={tab === "mint" || tab === "airdrop"}
            showAddress={
              tab === "transfer" || tab === "airdrop" || tab === "mint"
            }
          />
        </div>
      )}
      {!isProcessing && (tab === "orderbook" || tab === "withdraw") && (
        <div className="container rounded-t-2lg rounded-b-2lg rounded-tl-none border border-jacarta-100 p-6 dark:border-jacarta-600">
          <OrderbookTab
            tokenAddress={tokenAddress}
            tokenState={tokenState}
            symbol={symbol}
            decimals={decimals}
            tab={tab}
            key={"tokenAction-" + tokenAddress + "-" + tab}
            onSubmit={onSubmitOrder}
          />
        </div>
      )}
    </>
  );
}
