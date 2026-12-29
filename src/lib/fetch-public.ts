import "server-only";
import { isPublicHttpsUrl } from "./public-url";

const MAX_BYTES = 1_000_000;
const TIMEOUT = 10_000;

/**
 * Downloads a text from an address that somebody has written on the blockchain.
 * Only https and host names, at most 1 MB and 10 seconds. Every redirect is checked too.
 */
export async function fetchPublicText(
  address: string
): Promise<{ contentType: string; text: string }> {
  const signal = AbortSignal.timeout(TIMEOUT);
  let url = address;
  for (let redirects = 0; redirects <= 5; redirects++) {
    if (!isPublicHttpsUrl(url)) throw new Error("The address is not allowed");
    const response = await fetch(url, { signal, redirect: "manual" });
    const location = response.headers.get("location");
    if (response.status >= 300 && response.status < 400 && location) {
      await response.body?.cancel();
      url = new URL(location, url).href;
      continue;
    }
    const contentType = response.headers.get("content-type") ?? "";
    if (!response.ok || !response.body || contentType.startsWith("image/")) {
      await response.body?.cancel();
      if (!response.ok) throw new Error(`Status ${response.status}`);
      return { contentType, text: "" };
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > MAX_BYTES) throw new Error("The file is too large");
      chunks.push(chunk);
    }
    return { contentType, text: Buffer.concat(chunks).toString("utf8") };
  }
  throw new Error("Too many redirects");
}
