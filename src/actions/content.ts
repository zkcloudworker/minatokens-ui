"use server";
import { checkLimits, isLimited, TOO_MANY_REQUESTS } from "@/lib/action-limit";
import { generateImage as generateImageOnServer } from "@/lib/ai";
import {
  arweaveTxStatus as arweaveTxStatusOnServer,
  pinBase64ImageToArweave,
  pinStringToArweave,
} from "@/lib/arweave";
import { arweaveUrl } from "@/lib/arweave-url";
import { imageType, MAX_IMAGE_BYTES } from "@/lib/image-type";
import { metadataReceipt } from "@/lib/metadata-receipt";
import { isAddress, isArweaveHash, shortText } from "@/lib/validate";
import { pickTokenInfo } from "@/tokens/lib/info";
import { registerToken as registerTokenOnServer } from "@/tokens/lib/verify";

const MAX_IMAGE_BASE64 = Math.ceil(MAX_IMAGE_BYTES / 3) * 4;
const MAX_METADATA = 20_000;

/** Pins an image to Arweave and returns its hash. The site pays for it. */
export async function pinImage(
  imageBase64: string
): Promise<{ hash?: string; error?: string }> {
  if (await isLimited("upload")) return { error: TOO_MANY_REQUESTS };
  if (typeof imageBase64 !== "string" || imageBase64.length > MAX_IMAGE_BASE64)
    return { error: "The image is too large, the maximum size is 3 MB" };
  if (!imageType(imageBase64))
    return { error: "Only PNG, JPEG, GIF and WebP images are supported" };
  const hash = await pinBase64ImageToArweave(imageBase64);
  return hash ? { hash } : { error: "Failed to pin the image" };
}

/**
 * Pins the metadata of a token to Arweave. The receipt proves later, in
 * `registerToken`, that this site has pinned exactly this text.
 */
export async function pinTokenMetadata(
  text: string
): Promise<{ hash: string; metadata: string; receipt: string } | undefined> {
  await checkLimits("upload");
  if (typeof text !== "string" || text.length > MAX_METADATA) return undefined;
  let info: ReturnType<typeof pickTokenInfo>;
  try {
    info = pickTokenInfo(JSON.parse(text));
  } catch {
    return undefined;
  }
  if (!info?.symbol) return undefined;
  const metadata = JSON.stringify(info, null, 2);
  const hash = await pinStringToArweave(metadata);
  return hash
    ? { hash, metadata, receipt: metadataReceipt(hash, metadata) }
    : undefined;
}

export async function arweaveTxStatus(hash: string) {
  await checkLimits("read");
  if (!isArweaveHash(hash))
    return { success: false, error: "Invalid hash", url: arweaveUrl("") };
  return arweaveTxStatusOnServer(hash);
}

/** Adds a new token to the search when its contracts are on the blockchain. */
export async function registerToken(params: {
  tokenAddress: string;
  hash: string;
  metadata: string;
  receipt: string;
}): Promise<boolean> {
  await checkLimits("read");
  const { tokenAddress, hash, metadata, receipt } = params;
  if (
    !isAddress(tokenAddress) ||
    !isArweaveHash(hash) ||
    typeof metadata !== "string" ||
    metadata.length > 2 * MAX_METADATA
  )
    return false;
  return registerTokenOnServer({ tokenAddress, hash, metadata, receipt });
}

/** Generates an image of a token with AI. The site pays for it. */
export async function generateImage(params: {
  symbol: string;
  name: string;
  description?: string;
}): Promise<{ blob?: Blob; error?: string }> {
  if (await isLimited("ai")) return { error: "Too many AI image requests" };
  const symbol = shortText(params?.symbol, 10);
  const name = shortText(params?.name, 100);
  if (!symbol || !name) return { error: "Symbol and name are required" };
  return generateImageOnServer({
    symbol,
    name,
    description: shortText(params.description, 1000),
  });
}
