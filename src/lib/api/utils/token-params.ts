import type { TokenTransactionType } from "@silvana-one/api";

type TxType = Exclude<TokenTransactionType, "token:launch" | "token:airdrop">;

const AMOUNT_REQUIRED: TxType[] = [
  "token:mint",
  "token:burn",
  "token:redeem",
  "token:transfer",
  "token:offer:create",
  "token:bid:create",
  "token:offer:buy",
  "token:bid:sell",
  "token:offer:withdraw",
  "token:bid:withdraw",
];

/** For a purchase the price is the highest one that the user accepts, for a sale the lowest one. */
const PRICE_REQUIRED: TxType[] = [
  "token:offer:create",
  "token:bid:create",
  "token:offer:buy",
  "token:bid:sell",
  "token:redeem",
];

const MAX_UINT64 = 2 ** 64;

function isPositiveInteger(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value > 0 &&
    value < MAX_UINT64
  );
}

/** Checks the amounts of a new transaction. Returns the error for the answer, or undefined. */
export function checkTokenAmounts(
  txType: TxType,
  params: object
): string | undefined {
  const { amount, price, slippage } = params as {
    amount?: unknown;
    price?: unknown;
    slippage?: unknown;
  };
  if (AMOUNT_REQUIRED.includes(txType) && !isPositiveInteger(amount))
    return "Invalid amount, a positive integer is required";
  if (PRICE_REQUIRED.includes(txType) && !isPositiveInteger(price))
    return `Price is required for ${txType}, it must be a positive integer`;
  if (price !== undefined && price !== null && !isPositiveInteger(price))
    return "Invalid price";
  if (
    slippage !== undefined &&
    !(
      typeof slippage === "number" &&
      Number.isInteger(slippage) &&
      slippage >= 0 &&
      slippage < 1000
    )
  )
    return "Invalid slippage, it must be an integer from 0 to 999, in units of 0.1%";
  return undefined;
}

/**
 * The builder calculates these limits and returns them in `request`, and the prover needs them.
 * They protect the user, so a new request must not bring its own.
 */
export function removeCalculatedLimits(params: object): void {
  for (const name of ["minSupply", "minReserve", "maxSupply"])
    delete (params as Record<string, unknown>)[name];
}

/** Sets who sends a transaction of the site. A burn also names the owner of the tokens, here always the sender. */
export function setSender(
  params: { txType?: string; sender: string; nonce?: number },
  { sender, nonce }: { sender: string; nonce: number }
): void {
  params.sender = sender;
  params.nonce = nonce;
  if (params.txType === "token:burn")
    (params as { from?: string }).from = sender;
}

/** The memo of a transaction: at most 30 characters, without the amount if it does not fit. */
export function defaultMemo(
  action: string,
  amount: number,
  symbol: string
): string {
  const memo = `${action} ${amount} ${symbol}`;
  return memo.length > 30 ? `${action} ${symbol}`.substring(0, 30) : memo;
}

/** The MINA that the sender needs: both fees, and 1 MINA for each new account. */
export function requiredMina(params: {
  provingFee: number;
  fee: number;
  newAccounts: number;
}): number {
  return params.newAccounts + (params.provingFee + params.fee) / 1_000_000_000;
}
