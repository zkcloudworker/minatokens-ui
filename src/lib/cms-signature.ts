import Client from "mina-signer";

/** A signature is accepted for a day at most, so that a leaked one does not work forever. */
const MAX_EXPIRY_MS = 24 * 60 * 60 * 1000;

export interface CmsSignature {
  /** the signed message: a JSON object with the same expiry */
  data: string;
  field: string;
  scalar: string;
  expiry: number;
  publicKey: string;
}

/** Part of the signed message, so that no other signature can delete anything. */
export const CMS_DELETE_ACTION = "cms:delete";

/** Part of the signed message for classic collection migration contact requests. */
export const CLASSIC_MIGRATION_ACTION = "classic:migrate";

export type CmsSignatureAction =
  | typeof CMS_DELETE_ACTION
  | typeof CLASSIC_MIGRATION_ACTION;

export type CheckedCmsSignature =
  | { ok: true; publicKey: string; data: Record<string, unknown> }
  | { ok: false; error: string };

function parseObject(text: unknown): Record<string, unknown> | undefined {
  if (typeof text !== "string") return undefined;
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Checks the signature of a CMS request and returns who signed what.
 * Auro signs messages for the network it is connected to, so a signature made
 * on mainnet is valid only as a mainnet signature.
 * A signature made for one action is refused for every other one. Messages for
 * reading and storing have no action.
 */
export function checkCmsSignature(params: {
  signature: unknown;
  chain: "mina:mainnet" | "mina:devnet";
  action?: CmsSignatureAction;
  now?: number;
}): CheckedCmsSignature {
  const { signature, chain, action, now = Date.now() } = params;
  const parsed = parseObject(signature) as Partial<CmsSignature> | undefined;
  if (
    !parsed ||
    typeof parsed.field !== "string" ||
    typeof parsed.scalar !== "string" ||
    typeof parsed.expiry !== "number" ||
    typeof parsed.publicKey !== "string"
  )
    return { ok: false, error: "Invalid signature json" };
  const { field, scalar, expiry, publicKey } = parsed;

  const data = parseObject(parsed.data);
  if (!data) return { ok: false, error: "Invalid signature data" };
  if (data.action !== action)
    return { ok: false, error: "The signature was made for another action" };
  if (data.expiry !== expiry)
    return { ok: false, error: "Invalid signature expiry" };
  if (expiry < now) return { ok: false, error: "Signature expired" };
  if (expiry > now + MAX_EXPIRY_MS)
    return { ok: false, error: "The signature must expire within 24 hours" };

  const client = new Client({
    network: chain === "mina:mainnet" ? "mainnet" : "testnet",
  });
  let isValid = false;
  try {
    isValid = client.verifyMessage({
      data: parsed.data as string,
      signature: { field, scalar },
      publicKey,
    });
  } catch {
    // a broken address or number is not a valid signature
  }
  return isValid
    ? { ok: true, publicKey, data }
    : { ok: false, error: "Invalid signature" };
}
