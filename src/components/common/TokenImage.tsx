"use client";
import Image, { type ImageProps } from "next/image";
import { useState } from "react";
import { canOptimizeImage, tokenImageSources } from "@/lib/arweave-url";

/** The picture of a token. If one address fails, the next one of tokenImageSources() is shown. */
export function TokenImage({
  src,
  alt,
  ...props
}: Omit<ImageProps, "src" | "unoptimized" | "onError"> & { src?: string }) {
  const [failed, setFailed] = useState({ src, count: 0 });
  const sources = tokenImageSources(src);
  // another token starts again with its first address
  const index = failed.src === src ? failed.count : 0;
  const address = sources[index];
  return (
    <Image
      {...props}
      alt={alt}
      src={address}
      unoptimized={!canOptimizeImage(address)}
      onError={() => {
        if (index + 1 < sources.length) setFailed({ src, count: index + 1 });
      }}
    />
  );
}
