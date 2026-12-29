import "server-only";
import OpenAI from "openai";
import { log as logtail } from "@/lib/server-log";
import { getChain } from "./chain";
const log = logtail.with({
  service: "ai",
  chain: getChain(),
});

const DEFAULT_IMAGE_MODEL = "gpt-image-2.6-sunburst";

/** The limits of the callers are in src/actions/content.ts. */
export async function generateImage(params: {
  symbol: string;
  name: string;
  description?: string;
}): Promise<{ blob?: Blob; error?: string }> {
  const { symbol, name, description } = params;
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return { error: "AI images are not available" };
  const model = process.env.OPENAI_IMAGE_MODEL || DEFAULT_IMAGE_MODEL;
  const prompt = [
    `A vibrant, distinctive square logo of a crypto token on Mina Protocol with the name "${name}" and the symbol ${symbol}.`,
    description ? `About the token: ${description}.` : "",
    "One clear central subject, rich lighting, no borders and no watermarks.",
  ]
    .filter(Boolean)
    .join(" ");
  try {
    // a retry would be paid again, and the page waits at most 60 seconds
    const openai = new OpenAI({ apiKey, timeout: 55_000, maxRetries: 0 });
    const response = await openai.images.generate({
      model,
      prompt,
      size: "1024x1024",
      quality: "medium",
      output_format: "webp",
    });
    const image = response.data?.[0]?.b64_json;
    if (!image) {
      log.error("No image generated", { symbol, name, model });
      return { error: "AI error: no image generated" };
    }
    log.info("Image generated", { symbol, name, model, usage: response.usage });
    return {
      blob: new Blob([Buffer.from(image, "base64")], { type: "image/webp" }),
    };
  } catch (error) {
    log.error("Cannot generate an image", { symbol, name, model, error });
    const status = error instanceof OpenAI.APIError ? error.status : undefined;
    return {
      error:
        status === 400
          ? "The image was refused, please change the name or the description"
          : "Cannot generate an image now, please try again later",
    };
  }
}
