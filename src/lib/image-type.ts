/** The type of an image by its first bytes, or undefined if it is not a supported image. */
export function imageType(
  base64: string
): "image/png" | "image/jpeg" | "image/gif" | "image/webp" | undefined {
  let start: string;
  try {
    start = atob(base64.slice(0, 24));
  } catch {
    return undefined;
  }
  if (start.startsWith("\x89PNG\r\n\x1a\n")) return "image/png";
  if (start.startsWith("\xff\xd8\xff")) return "image/jpeg";
  if (start.startsWith("GIF87a") || start.startsWith("GIF89a"))
    return "image/gif";
  if (start.startsWith("RIFF") && start.slice(8, 12) === "WEBP")
    return "image/webp";
  return undefined;
}

/** Vercel accepts requests up to 4.5 MB, and an image as text is a third larger. */
export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;

export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];
