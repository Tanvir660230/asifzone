"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, FileText, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { toast } from "@/components/ui/toast";

export const RECEIPT_TYPES = "image/jpeg,image/png,image/webp,application/pdf";

/** The receipt chosen for a cost that isn't saved yet: a picture of it, or its name when it is a PDF. On a phone the
 * picker offers the camera. */
export function ReceiptPicker({ file, onChange }: { file: File | null; onChange: (f: File | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file?.type.startsWith("image/")) return setUrl(null);
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return (
    <div>
      {file ? (
        <div className="flex items-center gap-3 rounded-2xl bg-surface p-2 ring-1 ring-inset ring-line-subtle" data-testid="receipt-chosen">
          {url ? (
            // eslint-disable-next-line @next/next/no-img-element -- a file still on this device
            <img src={url} alt="" className="size-14 shrink-0 rounded-xl object-cover" />
          ) : (
            <span className="flex size-14 shrink-0 items-center justify-center rounded-xl bg-surface-muted text-fg-muted"><FileText size={20} aria-hidden="true" /></span>
          )}
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium text-fg">Receipt</span>
            <span className="block truncate text-xs text-fg-muted">{file.name}</span>
          </span>
          <IconButton type="button" aria-label="Remove the receipt" variant="ghost" onClick={() => onChange(null)}><X className="h-4 w-4" aria-hidden="true" /></IconButton>
        </div>
      ) : (
        <Button type="button" variant="outline" className="w-full" onClick={() => input.current?.click()} data-testid="receipt-add"><Camera size={16} aria-hidden="true" /> Add a photo of the receipt</Button>
      )}
      <ReceiptInput inputRef={input} onPick={onChange} />
    </div>
  );
}

/** The hidden file field behind a receipt button. */
export function ReceiptInput({ inputRef, onPick }: { inputRef: React.RefObject<HTMLInputElement | null>; onPick: (f: File) => void }) {
  return (
    <input ref={inputRef} type="file" accept={RECEIPT_TYPES} className="sr-only" tabIndex={-1} aria-hidden="true" data-testid="receipt-input"
      onChange={(e) => {
        const f = e.target.files?.[0];
        e.target.value = "";
        if (!f) return;
        if (!RECEIPT_TYPES.split(",").includes(f.type)) return void toast.error("Choose a photo (JPEG, PNG or WebP) or a PDF");
        onPick(f);
      }} />
  );
}
