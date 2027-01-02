"use client";

import type { ProductImage } from "@clothing-brand/shared";
import { cn } from "@/lib/utils";
import { Thumbnail } from "@/components/admin/thumbnail";
import { UiText } from "@/components/ui/ui-text";

interface VariantGalleryPickerProps {
  images: ProductImage[];
  /** Selected image ids in display order; the first is the variant's primary image. */
  value: string[];
  onChange: (ids: string[]) => void;
  label: string;
}

/** Click images in the order they should appear for this variant. Selecting adds to the end, clicking a selected image
 * removes it; the number badge shows the position and "Main" marks the first. Empty means "use the product's images". */
export function VariantGalleryPicker({ images, value, onChange, label }: VariantGalleryPickerProps) {
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id]);

  return (
    <div>
      <div className="flex flex-wrap gap-2" role="group" aria-label={`${label} gallery`}>
        {images.map((img) => {
          const position = value.indexOf(img.id);
          const selected = position !== -1;
          return (
            <button
              key={img.id}
              type="button"
              onClick={() => toggle(img.id)}
              aria-pressed={selected}
              aria-label={`${selected ? "Remove" : "Add"} ${img.altText || "image"} ${selected ? `(position ${position + 1})` : ""}`.trim()}
              className={cn(
                "relative h-14 w-14 overflow-hidden rounded border-2 transition",
                selected ? "border-accent ring-2 ring-accent/15" : "border-line-subtle opacity-70 hover:opacity-100",
              )}
            >
              <Thumbnail src={img.url} alt="" className="h-full w-full object-cover" />
              {selected && (
                <span className="absolute left-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-xs font-semibold text-accent-fg">
                  {position + 1}
                </span>
              )}
              {position === 0 && <span className="absolute inset-x-0 bottom-0 bg-accent/70 text-center text-caption leading-tight text-accent-fg"><UiText>Main</UiText></span>}
            </button>
          );
        })}
      </div>
      <p className="mt-1 text-xs text-fg-subtle">
        {value.length === 0
          ? "Using the product's images. Click images to give this variant its own gallery, in the order shown."
          : `${value.length} image${value.length === 1 ? "" : "s"} · the first is this variant's main image.`}{" "}
        {value.length > 0 && (
          <button type="button" className="underline hover:text-fg" onClick={() => onChange([])}>
            <UiText>Clear</UiText>
          </button>
        )}
      </p>
    </div>
  );
}
