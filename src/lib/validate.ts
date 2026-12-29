/**
 * Checks of values that come from a browser or from an API request.
 * A database filter also accepts objects, so every value must be checked to be a string.
 */

export function isAddress(value: unknown): value is string {
  return (
    typeof value === "string" && /^B62[1-9A-HJ-NP-Za-km-z]{52}$/.test(value)
  );
}

export function isTokenId(value: unknown): value is string {
  return (
    typeof value === "string" && /^[1-9A-HJ-NP-Za-km-z]{40,60}$/.test(value)
  );
}

export function isTxHash(value: unknown): value is string {
  return (
    typeof value === "string" && /^[1-9A-HJ-NP-Za-km-z]{50,60}$/.test(value)
  );
}

export function isJobId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9._-]{10,100}$/.test(value);
}

export function isArweaveHash(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
}

/** Up to `max` valid addresses without repetitions. */
export function addressList(value: unknown, max: number): string[] {
  if (!Array.isArray(value)) return [];
  return Array.from(new Set(value.filter(isAddress))).slice(0, max);
}

/** A whole number between `min` and `max`, or `fallback` for anything that is not a number. */
export function wholeNumber(
  value: unknown,
  min: number,
  max: number,
  fallback: number
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

/** A text of at most `max` characters, or undefined. */
export function shortText(value: unknown, max: number): string | undefined {
  return typeof value === "string" ? value.slice(0, max) : undefined;
}
