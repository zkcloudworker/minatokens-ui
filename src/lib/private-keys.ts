const PRIVATE_KEY = /^EK[1-9A-HJ-NP-Za-km-z]{50}$/;

/**
 * A copy of the value without private keys, at any depth.
 * The prover and the logs never need them: the transaction is already signed.
 */
export function withoutPrivateKeys<T>(value: T): T {
  if (Array.isArray(value)) return value.map(withoutPrivateKeys) as T;
  if (value === null || typeof value !== "object") return value;
  if (Object.getPrototypeOf(value) !== Object.prototype) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(
        ([name, field]) =>
          !/private_?key/i.test(name) &&
          name !== "privateMetadata" &&
          !(typeof field === "string" && PRIVATE_KEY.test(field))
      )
      .map(([name, field]) => [name, withoutPrivateKeys(field)])
  ) as T;
}
