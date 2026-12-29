/** MINA has 9 decimals, amounts and prices in the API are in nanomina. */
export const MINA_DECIMALS = 9;

/**
 * Converts what the user typed to the smallest units, without rounding errors:
 * 0.29 with 9 decimals is 290000000, while 0.29 * 10 ** 9 is 289999999.99999994.
 * More digits than the token has are cut off, so the result is never more than what was typed.
 */
export function toUnits(
  value: string | number | undefined,
  decimals: number
): number {
  if (value === undefined || value === "") return 0;
  const match = /^\+?(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(
    String(value).trim()
  );
  const whole = match?.[1] ?? "";
  const fraction = match?.[2] ?? "";
  if (match === null || whole + fraction === "")
    throw new Error(`Invalid number: ${value}`);
  const exponent = Number(match[3] ?? 0);
  if (Math.abs(exponent) > 100) throw new Error(`Invalid number: ${value}`);

  const digits = whole + fraction;
  const shift = decimals + exponent - fraction.length;
  const units =
    shift >= 0 ? digits + "0".repeat(shift) : digits.slice(0, shift) || "0";
  return Number(BigInt(units));
}

/** Converts the smallest units to the number that is shown to the user. */
export function fromUnits(
  units: number | bigint | string,
  decimals: number
): number {
  return Number(units) / 10 ** decimals;
}

/**
 * An amount or a price as people read it. It is not rounded to fewer digits than the chain has,
 * because people confirm a payment by this number. A value below 9 decimals keeps its first digits.
 */
export function formatAmount(value: number | undefined): string {
  if (value === undefined) return "-";
  return value.toLocaleString(
    "en-US",
    value === 0 || Math.abs(value) >= 1e-9
      ? { maximumFractionDigits: MINA_DECIMALS }
      : { maximumSignificantDigits: 4 }
  );
}

/**
 * The contracts keep the price in nanomina for 10 ** 9 of the smallest units of the token,
 * also if the token does not have 9 decimals.
 * @param price the price of one whole token in MINA
 */
export function toChainPrice(
  price: string | number | undefined,
  decimals: number
): number {
  return toUnits(price, 2 * MINA_DECIMALS - decimals);
}

/** The price of one whole token in MINA. */
export function fromChainPrice(
  price: number | bigint | string,
  decimals: number
): number {
  return fromUnits(price, 2 * MINA_DECIMALS - decimals);
}
