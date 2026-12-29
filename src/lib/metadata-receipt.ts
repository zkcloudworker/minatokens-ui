import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Proves that this site has pinned the metadata under this Arweave hash.
 * A new Arweave file can be read only after some minutes, so the browser sends
 * the metadata again together with the receipt when the token is deployed.
 */
export function metadataReceipt(
  hash: string,
  metadata: string,
  secret: string | undefined = process.env.API_SECRET
): string {
  if (!secret) throw new Error("API_SECRET is not set");
  return createHmac("sha256", secret)
    .update(`token-metadata\n${hash}\n${metadata}`)
    .digest("base64url");
}

export function isMetadataReceipt(
  receipt: unknown,
  hash: string,
  metadata: string,
  secret?: string
): boolean {
  if (typeof receipt !== "string") return false;
  const expected = Buffer.from(metadataReceipt(hash, metadata, secret));
  const received = Buffer.from(receipt);
  return (
    expected.length === received.length && timingSafeEqual(expected, received)
  );
}
