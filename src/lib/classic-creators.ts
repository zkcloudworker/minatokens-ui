import "server-only";
import { isAddress } from "@/lib/validate";

const MAX_COLLECTIONS_PER_CREATOR = 50;
const MAX_COLLECTION_NAME_LENGTH = 128;

function hasControlChars(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

/**
 * Parses `CLASSIC_CREATORS` (`{"<address>":["<collection>", ...]}`).
 * Identical on devnet and mainnet. Missing, empty, or malformed values return
 * an empty map without ever throwing or logging the raw setting.
 */
export function parseClassicCreators(
  raw: string | undefined
): ReadonlyMap<string, readonly string[]> {
  const empty = new Map<string, readonly string[]>();
  if (typeof raw !== "string") return empty;
  const trimmed = raw.trim();
  if (!trimmed) return empty;

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return empty;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return empty;
  }

  const map = new Map<string, readonly string[]>();
  for (const [address, value] of Object.entries(
    parsed as Record<string, unknown>
  )) {
    if (!isAddress(address) || !Array.isArray(value)) continue;
    const names: string[] = [];
    const seen = new Set<string>();
    for (const item of value) {
      if (typeof item !== "string") continue;
      const clean = item.trim();
      if (
        !clean ||
        clean.length > MAX_COLLECTION_NAME_LENGTH ||
        hasControlChars(clean)
      ) {
        continue;
      }
      if (!seen.has(clean)) {
        seen.add(clean);
        names.push(clean);
      }
      if (names.length >= MAX_COLLECTIONS_PER_CREATOR) break;
    }
    if (names.length > 0) {
      map.set(address, names);
    }
  }
  return map;
}

/**
 * Returns only the collection names configured for a single creator address,
 * or an empty list if the address is not listed or the setting is missing/invalid.
 */
export function getClassicCreatorCollections(
  address: string,
  ...rawArg: [raw?: string]
): readonly string[] {
  if (!isAddress(address)) return [];
  const source = rawArg.length > 0 ? rawArg[0] : process.env.CLASSIC_CREATORS;
  return parseClassicCreators(source).get(address) ?? [];
}
