"use client";

import { useEffect, useRef, useState, type Dispatch, type DragEvent, type SetStateAction } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  DndContext,
  closestCenter,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  rectSortingStrategy,
  useSortable,
  sortableKeyboardCoordinates,
  arrayMove,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { X, Upload, Sparkles, Star, GripVertical, RotateCw, Ruler, CircleCheck, TriangleAlert } from "lucide-react";
import type { ProductImage } from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { resolveImageUrl } from "@/lib/image-url";
import * as productsApi from "@/lib/api/products";
import * as aiApi from "@/lib/api/ai";
import { ApiError, getErrorMessage } from "@/lib/api-client";
import { takePendingUploads } from "@/lib/wizard/pending-uploads";
import { toast } from "@/components/ui/toast";
import { useCapability } from "@/hooks/use-capability";
import { cn } from "@/lib/utils";
import { fitPhoto } from "@/lib/fit-photo";
import { checkFit, imageSpec, ratioLabel, shapeName, type ImageSpec } from "@/lib/image-specs";

const ACCEPTED_TYPES = "image/jpeg,image/png,image/webp";

export interface StagedImage {
  key: string;
  file: File;
  previewUrl: string;
}

interface ImageUploaderProps {
  /** Omit while creating a new product (no id yet) — the uploader switches to staged mode:
   * files are held in memory until the caller uploads them once the product exists. */
  productId?: string;
  images?: ProductImage[];
  staged?: StagedImage[];
  onStagedChange?: Dispatch<SetStateAction<StagedImage[]>>;
}

/** A file on its way up (live mode): shown in the grid with its progress, or with its error and a Retry. */
interface UploadItem {
  key: string;
  file: File;
  previewUrl: string;
  progress: number;
  status: "queued" | "uploading" | "failed";
  error?: string;
}

function filesToStaged(files: File[]): StagedImage[] {
  return files.map((file) => ({
    key: typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `${file.name}-${Date.now()}-${Math.random()}`,
    file,
    previewUrl: URL.createObjectURL(file),
  }));
}

export function ImageUploader({ productId, images = [], staged = [], onStagedChange }: ImageUploaderProps) {
  const staticMode = !productId;
  const spec = imageSpec("productPhoto");
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [altDrafts, setAltDrafts] = useState<Record<string, string>>({});
  const [captionDrafts, setCaptionDrafts] = useState<Record<string, string>>({});
  const [generatingId, setGeneratingId] = useState<string | null>(null);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [cutToFit, setCutToFit] = useState(true);
  const [preparing, setPreparing] = useState(0);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const { data: aiStatus } = useQuery({ queryKey: ["ai-status"], queryFn: aiApi.getAiStatus });
  const canAi = useCapability("ai.use");
  const canUseAi = Boolean(aiStatus?.configured && canAi);

  // Live mode uploads one file per request, one at a time: a bad or failed file only fails itself (and can be
  // retried), and the server appends each image after the last, so going one by one keeps the order they were added.
  const [queue, setQueue] = useState<UploadItem[]>([]);
  const uploadingRef = useRef(false);

  function enqueue(files: File[]) {
    setQueue((q) => [...q, ...filesToStaged(files).map((f) => ({ ...f, progress: 0, status: "queued" as const }))]);
  }

  const patchItem = (key: string, change: Partial<UploadItem>) => setQueue((q) => q.map((i) => (i.key === key ? { ...i, ...change } : i)));

  useEffect(() => {
    if (staticMode || uploadingRef.current) return;
    const next = queue.find((q) => q.status === "queued");
    if (!next) return;
    uploadingRef.current = true;
    patchItem(next.key, { status: "uploading", progress: 0, error: undefined });
    productsApi
      .uploadProductImage(productId!, next.file, (fraction) => patchItem(next.key, { progress: fraction }))
      .then(async () => {
        await queryClient.invalidateQueries({ queryKey: ["product", productId] });
        URL.revokeObjectURL(next.previewUrl);
        setQueue((q) => q.filter((i) => i.key !== next.key));
      })
      .catch((err) => patchItem(next.key, { status: "failed", error: getErrorMessage(err, "Upload failed") }))
      .finally(() => {
        uploadingRef.current = false;
        setQueue((q) => [...q]); // look for the next queued file
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queue, staticMode, productId]);

  // Photos staged before this product existed (the new-product wizard hands them over on creation) go up here, through
  // the same queue — so if one fails, it's right here with a Retry, not lost.
  useEffect(() => {
    if (!productId) return;
    const files = takePendingUploads(productId);
    if (files.length) enqueue(files);
  }, [productId]);

  const failedCount = queue.filter((q) => q.status === "failed").length;
  const inFlightCount = queue.length - failedCount;
  const retryItem = (key: string) => patchItem(key, { status: "queued", progress: 0, error: undefined });
  const retryAllFailed = () => setQueue((q) => q.map((i) => (i.status === "failed" ? { ...i, status: "queued", progress: 0, error: undefined } : i)));
  function discardItem(key: string) {
    const item = queue.find((i) => i.key === key);
    if (item) URL.revokeObjectURL(item.previewUrl);
    setQueue((q) => q.filter((i) => i.key !== key));
  }
  const deleteMutation = useMutation({
    mutationFn: (imageId: string) => productsApi.deleteProductImage(productId!, imageId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["product", productId] }),
  });
  const altTextMutation = useMutation({ meta: { reportedByCaller: true },
    mutationFn: ({ imageId, altText }: { imageId: string; altText: string }) =>
      productsApi.updateProductImageAltText(productId!, imageId, altText),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["product", productId] }),
  });
  const captionMutation = useMutation({
    mutationFn: ({ imageId, caption }: { imageId: string; caption: string }) => productsApi.updateProductImage(productId!, imageId, { caption }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["product", productId] }),
    onError: (err) => setError(err instanceof ApiError ? err.message : "Couldn't save the caption"),
  });
  const reorderMutation = useMutation({
    mutationFn: (imageIds: string[]) => productsApi.reorderProductImages(productId!, imageIds),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["product", productId] }),
  });

  function altValue(img: ProductImage) {
    return altDrafts[img.id] ?? img.altText ?? "";
  }

  async function handleGenerateAlt(img: ProductImage) {
    setGeneratingId(img.id);
    try {
      const { text } = await aiApi.generateImageAltText(img.url);
      setAltDrafts((d) => ({ ...d, [img.id]: text }));
      await altTextMutation.mutateAsync({ imageId: img.id, altText: text });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Couldn't generate alt text");
    } finally {
      setGeneratingId(null);
    }
  }

  async function handleFilesSelected(fileList: FileList | File[] | null) {
    const picked = fileList ? Array.from(fileList) : [];
    if (!picked.length) return;
    setError(null);
    // Cleared once the files are read out, so the same photo can be picked again.
    if (inputRef.current) inputRef.current.value = "";

    let files = picked;
    if (cutToFit) {
      setPreparing((n) => n + picked.length);
      files = [];
      // One at a time: a phone photo is tens of megabytes once opened.
      for (const file of picked) files.push(await fitPhoto(file, spec));
      setPreparing((n) => n - picked.length);
    }

    if (staticMode) {
      // Trimming takes a moment: photos added or removed meanwhile are kept as they are now.
      const added = filesToStaged(files);
      onStagedChange?.((now) => [...now, ...added]);
      return;
    }
    enqueue(files);
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDraggingFiles(false);
    handleFilesSelected(e.dataTransfer.files);
  }

  function removeStaged(key: string) {
    const target = staged.find((s) => s.key === key);
    if (target) URL.revokeObjectURL(target.previewUrl);
    onStagedChange?.(staged.filter((s) => s.key !== key));
  }

  function setMain(index: number) {
    if (staticMode) {
      onStagedChange?.(arrayMove(staged, index, 0));
    } else {
      const ids = images.map((img) => img.id);
      reorderMutation.mutate(arrayMove(ids, index, 0));
    }
  }

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    if (staticMode) {
      const oldIndex = staged.findIndex((s) => s.key === active.id);
      const newIndex = staged.findIndex((s) => s.key === over.id);
      if (oldIndex === -1 || newIndex === -1) return;
      onStagedChange?.(arrayMove(staged, oldIndex, newIndex));
    } else {
      const ids = images.map((img) => img.id);
      const oldIndex = ids.indexOf(active.id as string);
      const newIndex = ids.indexOf(over.id as string);
      if (oldIndex === -1 || newIndex === -1) return;
      reorderMutation.mutate(arrayMove(ids, oldIndex, newIndex));
    }
  }

  // The thumbnails take the product page's photo shape, so how a photo sits in it is visible before it reaches the store.
  const thumbFit = spec.fit === "contain" ? "object-contain" : "object-cover";
  const thumbAspect = `${spec.ratio[0]} / ${spec.ratio[1]}`;

  const sortableIds = staticMode ? staged.map((s) => s.key) : images.map((img) => img.id);
  const count = sortableIds.length + (staticMode ? 0 : queue.length);

  return (
    <div>
      {/* The one shape every product photo is shown in — said up front, so photos are exported for it, not cropped. */}
      <p className="mb-3 flex items-start gap-2 rounded-xl bg-surface-muted px-3 py-2.5 text-xs text-fg-muted" data-testid="product-photo-spec">
        <Ruler size={14} className="mt-px shrink-0 text-fg" aria-hidden="true" />
        <span>
          <span className="font-medium tabular-nums text-fg">
            {spec.width} × {spec.height} px · {ratioLabel(spec.ratio)} {shapeName(spec.ratio)}
          </span>{" "}
          — the shape {spec.usedIn} shows photos in. Use at least {spec.minWidth} px wide.
        </span>
      </p>
      <div
        className={cn(
          "mb-4 grid grid-cols-2 gap-3 rounded-2xl border-2 border-dashed p-2 transition-colors duration-base sm:grid-cols-3 lg:grid-cols-4",
          isDraggingFiles ? "border-accent/40 bg-accent/[0.03]" : "border-transparent",
        )}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDraggingFiles(true);
        }}
        onDragLeave={() => setIsDraggingFiles(false)}
        onDrop={handleDrop}
      >
        {/* Explicit id: dnd-kit auto-generates aria-describedby ids from a render-order counter
            when none is given, which drifts between the server render and the client hydration
            pass in Next.js and throws a "Prop did not match" warning — a fixed id avoids that. */}
        <DndContext id="image-uploader-dnd" sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <SortableContext items={sortableIds} strategy={rectSortingStrategy}>
            {staticMode
              ? staged.map((item, index) => (
                  <SortableThumb key={item.key} id={item.key} aspect={thumbAspect} isMain={index === 0} onSetMain={() => setMain(index)}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={item.previewUrl} alt="" className={cn("h-full w-full", thumbFit)} />
                    <button
                      onClick={() => removeStaged(item.key)}
                      className="absolute right-1.5 top-1.5 rounded-full bg-accent/70 p-1.5 text-accent-fg backdrop-blur-sm opacity-0 transition-opacity duration-fast group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100"
                      aria-label="Remove image"
                    >
                      <X size={14} />
                    </button>
                  </SortableThumb>
                ))
              : images.map((img, index) => (
                  <div key={img.id} className="space-y-1">
                    <SortableThumb id={img.id} aspect={thumbAspect} isMain={index === 0} onSetMain={() => setMain(index)}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={resolveImageUrl(img.url)}
                        alt={img.altText ?? ""}
                        className={cn("h-full w-full", thumbFit)}
                      />
                      <button
                        onClick={() => deleteMutation.mutate(img.id)}
                        className="absolute right-1.5 top-1.5 rounded-full bg-accent/70 p-1.5 text-accent-fg backdrop-blur-sm opacity-0 transition-opacity duration-fast group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100"
                        aria-label="Remove image"
                      >
                        <X size={14} />
                      </button>
                    </SortableThumb>
                    <div className="flex items-center gap-1">
                      <Input
                        value={altValue(img)}
                        placeholder="Alt text"
                        aria-label="Image alt text"
                        className="h-7 text-xs"
                        onChange={(e) => setAltDrafts((d) => ({ ...d, [img.id]: e.target.value }))}
                        onBlur={() => {
                          const value = altValue(img);
                          if (value !== (img.altText ?? "")) altTextMutation.mutate({ imageId: img.id, altText: value });
                        }}
                      />
                      {canUseAi && (
                        <button
                          type="button"
                          onClick={() => handleGenerateAlt(img)}
                          disabled={generatingId === img.id}
                          aria-label="Generate alt text with AI"
                          className="shrink-0 rounded-md p-1.5 text-fg-muted hover:bg-accent/[0.05] hover:text-fg disabled:opacity-50"
                        >
                          <Sparkles size={13} />
                        </button>
                      )}
                    </div>
                    <Input
                      value={captionDrafts[img.id] ?? img.caption ?? ""}
                      placeholder="Caption (optional)"
                      aria-label="Image caption"
                      className="h-7 text-xs"
                      onChange={(e) => setCaptionDrafts((d) => ({ ...d, [img.id]: e.target.value }))}
                      onBlur={() => {
                        const value = captionDrafts[img.id] ?? img.caption ?? "";
                        if (value !== (img.caption ?? "")) captionMutation.mutate({ imageId: img.id, caption: value });
                      }}
                    />
                    {img.width && img.height && <PhotoFit spec={spec} width={img.width} height={img.height} />}
                  </div>
                ))}
          </SortableContext>
        </DndContext>

        {!staticMode &&
          queue.map((item) => (
            <div key={item.key} style={{ aspectRatio: thumbAspect }} className="ui-inset relative overflow-hidden" data-testid="upload-item" data-status={item.status}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={item.previewUrl} alt="" className={cn("h-full w-full", thumbFit, item.status !== "failed" && "opacity-50")} />
              {item.status === "failed" ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-surface/90 p-2 text-center backdrop-blur-sm" role="alert">
                  <p className="text-xs font-medium text-danger-fg">Couldn&rsquo;t upload {item.file.name}</p>
                  <p className="line-clamp-2 text-xs text-fg-muted">{item.error}</p>
                  <div className="flex items-center gap-2">
                    <Button type="button" size="sm" variant="outline" onClick={() => retryItem(item.key)}>
                      <RotateCw size={12} /> Retry
                    </Button>
                    <button type="button" onClick={() => discardItem(item.key)} className="text-xs text-fg-muted underline hover:text-fg">
                      Remove
                    </button>
                  </div>
                </div>
              ) : (
                <div className="absolute inset-x-2 bottom-2">
                  <div className="h-1.5 overflow-hidden rounded-full bg-accent/20" role="progressbar" aria-valuenow={Math.round(item.progress * 100)} aria-valuemin={0} aria-valuemax={100} aria-label={`Uploading ${item.file.name}`}>
                    <div className="h-full rounded-full bg-accent transition-all duration-150" style={{ width: `${Math.round(item.progress * 100)}%` }} />
                  </div>
                  <p className="mt-1 text-center text-xs font-medium text-fg">{item.status === "queued" ? "Waiting…" : `${Math.round(item.progress * 100)}%`}</p>
                </div>
              )}
            </div>
          ))}

        {count === 0 && (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="col-span-2 flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line-strong bg-surface-muted/60 px-4 py-10 text-center transition-colors duration-base hover:border-line-strong hover:bg-surface-muted sm:col-span-3 lg:col-span-4"
          >
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-surface text-fg-muted shadow-sm ring-1 ring-line-subtle">
              <Upload size={18} aria-hidden="true" />
            </span>
            <span className="text-sm font-medium text-fg">Drop photos here, or browse</span>
            <span className="text-xs text-fg-muted">JPEG, PNG or WebP · up to 8 MB each · stored as optimised WebP</span>
            <span className="text-xs font-medium tabular-nums text-fg">
              Best at {spec.width} × {spec.height} px ({ratioLabel(spec.ratio)}, {shapeName(spec.ratio)})
            </span>
          </button>
        )}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept={ACCEPTED_TYPES}
        multiple
        className="hidden"
        onChange={(e) => handleFilesSelected(e.target.files)}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" size="sm" onClick={() => inputRef.current?.click()}>
          <Upload size={14} aria-hidden="true" /> Upload images
        </Button>
        <label className="flex min-h-8 items-center gap-2 text-xs text-fg">
          <Checkbox checked={cutToFit} onChange={(e) => setCutToFit(e.target.checked)} data-testid="cut-to-fit" />
          Trim photos that are nearly {ratioLabel(spec.ratio)} to fit
        </label>
        {preparing > 0 && (
          <span className="text-xs text-fg-muted" role="status">
            Preparing {preparing} photo{preparing === 1 ? "" : "s"}…
          </span>
        )}
        {count > 0 && <span className="text-xs text-fg-muted">Drag to reorder · the first photo is the cover</span>}
        {inFlightCount > 0 && (
          <span className="text-xs text-fg-muted" role="status" data-testid="upload-status">
            Uploading {inFlightCount} image{inFlightCount === 1 ? "" : "s"}…
          </span>
        )}
        {failedCount > 0 && (
          <span className="flex items-center gap-2 text-xs text-danger-fg" data-testid="upload-failed-summary">
            {failedCount} failed
            {failedCount > 1 && (
              <button type="button" onClick={retryAllFailed} className="underline hover:text-danger-fg">
                Retry all
              </button>
            )}
          </span>
        )}
      </div>
      {error && <p className="mt-2 text-xs text-danger-fg">{error}</p>}
    </div>
  );
}

interface SortableThumbProps {
  id: string;
  /** CSS aspect-ratio of the store's product photo frame. */
  aspect: string;
  isMain: boolean;
  onSetMain: () => void;
  children: React.ReactNode;
}

function SortableThumb({ id, aspect, isMain, onSetMain, children }: SortableThumbProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  const style = { transform: CSS.Transform.toString(transform), transition, aspectRatio: aspect };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        "group relative overflow-hidden rounded-xl border border-line-subtle bg-surface-muted",
        isDragging && "z-10 shadow-floatLg ring-2 ring-accent/20",
      )}
    >
      {children}
      <button
        type="button"
        className="absolute left-1.5 top-1.5 touch-none rounded-full bg-accent/70 p-1.5 text-accent-fg backdrop-blur-sm active:cursor-grabbing opacity-0 transition-opacity duration-fast group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100"
        aria-label="Drag to reorder"
        {...attributes}
        {...listeners}
      >
        <GripVertical size={14} />
      </button>
      {isMain ? (
        <span className="absolute bottom-1.5 left-1.5 flex items-center gap-1 rounded-full bg-accent/80 px-2 py-0.5 text-xs font-medium text-accent-fg backdrop-blur-sm">
          <Star size={10} className="fill-current" aria-hidden="true" /> Cover
        </span>
      ) : (
        <button
          type="button"
          onClick={onSetMain}
          className="absolute bottom-1.5 left-1.5 rounded-full bg-accent/70 px-2 py-0.5 text-xs font-medium text-accent-fg backdrop-blur-sm opacity-0 transition-opacity duration-fast group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100"
        >
          Make cover
        </button>
      )}
    </div>
  );
}

/** Under a saved photo: its size, and whether it fits the store's product photo frame (or what gets cut off). */
function PhotoFit({ spec, width, height }: { spec: ImageSpec; width: number; height: number }) {
  const verdict = checkFit(spec, width, height);
  if (verdict.kind === "ok") {
    return (
      <p className="flex items-center gap-1 text-xs tabular-nums text-fg-subtle" data-testid="photo-fit" data-fit="ok">
        <CircleCheck size={11} className="shrink-0 text-success-fg" aria-hidden="true" />
        {width} × {height} px
      </p>
    );
  }
  return (
    <p className="flex items-start gap-1 text-xs text-warning-fg" data-testid="photo-fit" data-fit={verdict.kind} title={verdict.message}>
      <TriangleAlert size={11} className="mt-px shrink-0" aria-hidden="true" />
      {verdict.short}
    </p>
  );
}
