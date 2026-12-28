import { TokenInfo } from "./token";

const TEXT_FIELDS = [
  ["symbol", 10],
  ["name", 100],
  ["description", 5000],
  ["image", 500],
  ["twitter", 200],
  ["discord", 200],
  ["telegram", 200],
  ["instagram", 200],
  ["facebook", 200],
  ["website", 300],
  ["tokenContractCode", 300],
  ["launchpad", 300],
] as const;

/** Text that starts with a scheme other than http or https, for example "javascript:". */
const OTHER_SCHEME = /^\s*(?!https?:)[a-z][a-z0-9+.-]*:/i;

/**
 * The known fields of token metadata, without anything else.
 * Anybody can write the metadata of a token, so it must not set other fields
 * of the search index, and its links must be web links.
 */
export function pickTokenInfo(
  metadata: unknown
): Partial<TokenInfo> | undefined {
  if (
    metadata === null ||
    typeof metadata !== "object" ||
    Array.isArray(metadata)
  )
    return undefined;
  const source = metadata as Record<string, unknown>;
  const info: Partial<TokenInfo> = {};
  for (const [field, maxLength] of TEXT_FIELDS) {
    const value = source[field];
    if (typeof value !== "string") continue;
    const isLink = !["symbol", "name", "description"].includes(field);
    if (isLink && OTHER_SCHEME.test(value)) continue;
    info[field] = value.slice(0, maxLength);
  }
  if (Array.isArray(source.adminContractsCode))
    info.adminContractsCode = source.adminContractsCode
      .filter(
        (link): link is string =>
          typeof link === "string" && !OTHER_SCHEME.test(link)
      )
      .slice(0, 10)
      .map((link) => link.slice(0, 300));
  if (typeof source.isMDA === "boolean") info.isMDA = source.isMDA;
  return info;
}
