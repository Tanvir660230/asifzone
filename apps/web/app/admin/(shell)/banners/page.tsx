"use client";

import { useState } from "react";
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
import { SortableContext, rectSortingStrategy, useSortable, sortableKeyboardCoordinates, arrayMove } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, ImageOff, Pencil, Plus, Trash2 } from "lucide-react";
import type { Banner, CreateBannerInput } from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import { IconButton } from "@/components/ui/icon-button";
import { Switch } from "@/components/ui/switch";
import { ListPage } from "@/components/admin/patterns/list-page";
import { BannerForm } from "@/components/admin/banner-form";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { toast } from "@/components/ui/toast";
import * as bannersApi from "@/lib/api/admin-banners";
import { ApiError } from "@/lib/api-client";
import { scheduleStatus } from "@/lib/datetime-local";
import { cn } from "@/lib/utils";
import { resolveImageUrl } from "@/lib/image-url";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/empty-state";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

export default function BannersPage() {
  const queryClient = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["admin-banners"], queryFn: bannersApi.listBanners });
  const [formOpen, setFormOpen] = useState(false);
  const [editingBanner, setEditingBanner] = useState<Banner | null>(null);
  const { confirm, dialog: confirmDialog } = useConfirmDialog();

  function invalidate() {
    return queryClient.invalidateQueries({ queryKey: ["admin-banners"] });
  }

  const createMutation = useMutation({ meta: { reportedByCaller: true }, mutationFn: bannersApi.createBanner, onSuccess: invalidate });
  const updateMutation = useMutation({ meta: { reportedByCaller: true },
    mutationFn: ({ id, input }: { id: string; input: CreateBannerInput }) => bannersApi.updateBanner(id, input),
    onSuccess: invalidate,
  });
  const toggleMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) => bannersApi.updateBanner(id, { isActive }),
    onSuccess: invalidate,
  });
  const deleteMutation = useMutation({ meta: { reportedByCaller: true },
    mutationFn: bannersApi.deleteBanner,
    onSuccess: () => {
      invalidate();
      toast.success("Banner deleted");
    },
  });
  const reorderMutation = useMutation({
    mutationFn: bannersApi.reorderBanners,
    onSuccess: invalidate,
    onError: (err) => toast.error(err instanceof ApiError ? err.message : "Couldn't save the new order"),
  });

  const banners = data?.banners ?? [];

  function openCreate() {
    setEditingBanner(null);
    setFormOpen(true);
  }

  function openEdit(banner: Banner) {
    setEditingBanner(banner);
    setFormOpen(true);
  }

  async function handleFormSubmit(values: CreateBannerInput) {
    if (editingBanner) {
      await updateMutation.mutateAsync({ id: editingBanner.id, input: values });
    } else {
      await createMutation.mutateAsync(values);
    }
    setFormOpen(false);
  }

  async function handleDelete(banner: Banner) {
    if (!(await confirm("Delete this banner?"))) return;
    await deleteMutation.mutateAsync(banner.id);
  }

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const ids = banners.map((b) => b.id);
    const oldIndex = ids.indexOf(active.id as string);
    const newIndex = ids.indexOf(over.id as string);
    if (oldIndex === -1 || newIndex === -1) return;
    reorderMutation.mutate(arrayMove(ids, oldIndex, newIndex));
  }

  return (
    <ListPage
      title="Banners"
      action={
        <Button variant="brass" onClick={openCreate}>
          <Plus size={16} /> Add banner
        </Button>
      }
    >

      {isLoading && (
        <div className="space-y-3">
          <Skeleton className="h-48 w-full rounded-2xl" />
          <Skeleton className="h-48 w-full rounded-2xl" />
        </div>
      )}
      {isError && <ErrorState title="Banners couldn't be loaded" onRetry={() => void refetch()} />}
      {!isLoading && !isError && banners.length === 0 && (
        <p className="text-fg-subtle"><UiText>No banners yet — the homepage hero uses a default layout until you add one.</UiText></p>
      )}
      {!isLoading && banners.length > 0 && (
        <DndContext id="banners-dnd" sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <SortableContext items={banners.map((b) => b.id)} strategy={rectSortingStrategy}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {banners.map((b) => (
                <SortableBannerCard
                  key={b.id}
                  banner={b}
                  onEdit={openEdit}
                  onDelete={handleDelete}
                  onToggle={(isActive) => toggleMutation.mutate({ id: b.id, isActive })}
                />
              ))}
            </div>
          </SortableContext>
        </DndContext>
      )}

      <Modal open={formOpen} onClose={() => setFormOpen(false)} title={editingBanner ? "Edit banner" : "Add banner"}>
        <BannerForm
          banner={editingBanner}
          submitLabel={editingBanner ? "Save changes" : "Add banner"}
          onSubmit={handleFormSubmit}
          onCancel={() => setFormOpen(false)}
        />
      </Modal>
      {confirmDialog}
    </ListPage>
  );
}

function SortableBannerCard({
  banner,
  onEdit,
  onDelete,
  onToggle,
}: {
  banner: Banner;
  onEdit: (banner: Banner) => void;
  onDelete: (banner: Banner) => void;
  onToggle: (isActive: boolean) => void;
}) {
  const t = useUiWords();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: banner.id });
  const style = { transform: CSS.Transform.toString(transform), transition };
  const status = scheduleStatus(banner);

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        "overflow-hidden rounded-lg border border-line-subtle bg-surface transition-opacity",
        isDragging && "z-10 shadow-float ring-2 ring-line-strong",
        !banner.isActive && "opacity-70",
      )}
    >
      <div className="relative">
        <BannerPicture src={resolveImageUrl(banner.imageUrl)} alt={banner.altText ?? banner.title ?? ""} />
        <button
          type="button"
          className="absolute left-2 top-2 touch-none rounded-full bg-accent/60 p-1.5 text-accent-fg active:cursor-grabbing"
          aria-label={t("Drag to reorder")}
          {...attributes}
          {...listeners}
        >
          <GripVertical size={14} />
        </button>
      </div>
      <div className="p-4">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Badge><UiText>{banner.placement === "HERO_CAROUSEL" ? "Hero" : "Promo strip"}</UiText></Badge>
            {status && <Badge className={status.className}><UiText>{status.label}</UiText></Badge>}
          </div>
          <div className="-mr-2 flex items-center">
            <IconButton aria-label={banner.title ? fill(t("Edit {name}"), { name: banner.title }) : t("Edit banner")} onClick={() => onEdit(banner)}>
              <Pencil size={15} />
            </IconButton>
            <IconButton aria-label={banner.title ? fill(t("Delete {name}"), { name: banner.title }) : t("Delete banner")} className="hover:text-danger-fg" onClick={() => onDelete(banner)}>
              <Trash2 size={15} />
            </IconButton>
          </div>
        </div>
        <p className={cn("text-sm font-medium", banner.title ? "text-fg" : "text-fg-subtle")}>{banner.title || t("No title")}</p>
        {banner.subtitle && <p className="text-xs text-fg-muted">{banner.subtitle}</p>}
        <div className="mt-3 flex min-h-11 items-center justify-between gap-3 border-t border-line-subtle pt-3">
          <span className="text-sm text-fg"><UiText>{banner.isActive ? "Shown on the website" : "Hidden"}</UiText></span>
          <Switch aria-label={banner.title ? fill(t("Show {name} on the website"), { name: banner.title }) : t("Show this banner on the website")} checked={banner.isActive} onChange={onToggle} />
        </div>
      </div>
    </div>
  );
}

/** The banner's picture; a file that no longer loads says so instead of showing broken alt text under the handle. */
function BannerPicture({ src, alt }: { src: string; alt: string }) {
  const [broken, setBroken] = useState(false);
  if (broken || !src) {
    return (
      <div className="flex h-36 w-full flex-col items-center justify-center gap-1.5 bg-surface-muted text-fg-subtle">
        <ImageOff size={20} aria-hidden="true" />
        <span className="text-xs"><UiText>Picture missing — edit to upload it again</UiText></span>
      </div>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} className="h-36 w-full object-cover" onError={() => setBroken(true)} />;
}
