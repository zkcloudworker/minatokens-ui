import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { getLaunchpadUrl } from "@/lib/chain";

/** Only the site can make this value, so nobody can unsubscribe somebody else. */
function signature(email: string): string {
  const secret = process.env.API_SECRET;
  if (!secret) throw new Error("API_SECRET is not set");
  return createHmac("sha256", secret)
    .update(`unsubscribe:${email}`)
    .digest("base64url");
}

export function unsubscribeUrl(email: string): string {
  const query = new URLSearchParams({ email, key: signature(email) });
  return `${getLaunchpadUrl()}/api/unsubscribe?${query}`;
}

export function isUnsubscribeKey(email: string, key: string): boolean {
  const expected = Buffer.from(signature(email));
  const actual = Buffer.from(key);
  return (
    actual.length === expected.length && timingSafeEqual(actual, expected)
  );
}
