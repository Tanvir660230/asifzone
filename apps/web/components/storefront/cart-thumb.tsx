"use client";

import { useState } from "react";
import Image from "next/image";
import { resolveImageUrl } from "@/lib/image-url";

/**
 * A bag line's photo. The bag keeps the photo's address from the day the item was added, so a product whose photos
 * were replaced since leaves an old bag pointing at a file that is gone — the browser then prints the product name
 * over the tile (seen live on Tahafi, 2026-12-20). A photo that fails to load leaves the plain tile instead.
 */
export function CartThumb({ imageUrl, alt, sizes }: { imageUrl: string | null | undefined; alt: string; sizes: string }) {
  const [failed, setFailed] = useState(false);
  if (!imageUrl || failed) return null;
  return <Image src={resolveImageUrl(imageUrl)} alt={alt} fill sizes={sizes} className="object-cover" onError={() => setFailed(true)} />;
}
