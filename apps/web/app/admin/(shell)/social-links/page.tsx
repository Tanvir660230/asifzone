"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { createSocialLinkSchema, type CreateSocialLinkInput, type SocialLink } from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Modal } from "@/components/ui/modal";
import { ListPage } from "@/components/admin/patterns/list-page";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { toast } from "@/components/ui/toast";
import { SOCIAL_PLATFORM_META, SocialIcon } from "@/components/social-icon";
import * as socialLinksApi from "@/lib/api/admin-social-links";
import { ApiError } from "@/lib/api-client";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/empty-state";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

export default function SocialLinksPage() {
  const t = useUiWords();
  const queryClient = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["admin-social-links"], queryFn: socialLinksApi.listSocialLinks });
  const [showCreate, setShowCreate] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const { confirm, dialog: confirmDialog } = useConfirmDialog();

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["admin-social-links"] });

  const createMutation = useMutation({ meta: { reportedByCaller: true }, mutationFn: socialLinksApi.createSocialLink, onSuccess: invalidate });
  const updateMutation = useMutation({ meta: { reportedByCaller: true },
    mutationFn: ({ id, ...input }: { id: string } & Parameters<typeof socialLinksApi.updateSocialLink>[1]) =>
      socialLinksApi.updateSocialLink(id, input),
    onSuccess: invalidate,
  });
  const deleteMutation = useMutation({ meta: { reportedByCaller: true },
    mutationFn: socialLinksApi.deleteSocialLink,
    onSuccess: () => {
      invalidate();
      toast.success("Social link deleted");
    },
  });

  const {
    register,
    handleSubmit,
    watch,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CreateSocialLinkInput>({
    resolver: zodResolver(createSocialLinkSchema),
    defaultValues: { platform: "FACEBOOK", url: "", isActive: true, sortOrder: 0 },
  });
  const platform = watch("platform");

  const links = data?.links ?? [];

  async function onSubmit(values: CreateSocialLinkInput) {
    setFormError(null);
    try {
      await createMutation.mutateAsync({ ...values, sortOrder: links.length });
      setShowCreate(false);
      reset({ platform: "FACEBOOK", url: "", isActive: true, sortOrder: 0 });
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Failed to add social link");
    }
  }

  async function handleDelete(link: SocialLink) {
    if (!(await confirm(fill(t("Remove the {name} link?"), { name: t(SOCIAL_PLATFORM_META[link.platform].label) })))) return;
    await deleteMutation.mutateAsync(link.id);
  }

  const [reordering, setReordering] = useState(false);

  async function move(index: number, direction: -1 | 1) {
    const target = links[index + direction];
    const current = links[index];
    if (!target || !current) return;
    // No dedicated reorder endpoint exists for social links (unlike banners/categories/payment
    // methods) — batching these two into one Promise.all at least means a failure of either leg
    // surfaces as a single error instead of silently leaving sort order half-swapped with no
    // feedback, which the previous fire-and-forget two-mutation version could do.
    setReordering(true);
    try {
      await Promise.all([
        updateMutation.mutateAsync({ id: current.id, sortOrder: target.sortOrder }),
        updateMutation.mutateAsync({ id: target.id, sortOrder: current.sortOrder }),
      ]);
    } catch {
      toast.error("Couldn't reorder — try again");
    } finally {
      setReordering(false);
    }
  }

  return (
    <ListPage
      title="Social links"
      action={
        <Button variant="brass" onClick={() => setShowCreate(true)}>
          <Plus size={16} /> Add link
        </Button>
      }
    >
      <p data-page-intro="" className="mb-4 text-sm text-fg-muted">
        <UiText>Shown as icons in the storefront footer, in the order below. Only active links appear on the site.</UiText>
      </p>

      <div className="ui-card overflow-hidden">
        {isLoading && (
          <div className="space-y-2 p-6 max-sm:px-4 max-sm:py-5">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        )}
        {isError && <ErrorState title="Social links couldn't be loaded" onRetry={() => void refetch()} />}
        {!isLoading && !isError && links.length === 0 && (
          <p className="p-6 text-sm text-fg-subtle max-sm:px-4 max-sm:py-5"><UiText>No social links yet — add one to show its icon in the footer.</UiText></p>
        )}
        {links.length > 0 && (
          <ul className="divide-y divide-line-subtle">
            {links.map((link, index) => {
              const meta = SOCIAL_PLATFORM_META[link.platform];
              return (
                <li key={link.id} className="flex items-center gap-2.5 px-4 py-3 sm:gap-4">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-line text-fg">
                    <SocialIcon platform={link.platform} size={16} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-fg">{link.platform === "OTHER" ? link.label : meta.label}</p>
                    <p className="truncate text-xs text-fg-subtle">{link.url}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      onClick={() => move(index, -1)}
                      disabled={index === 0 || reordering}
                      className="rounded p-1.5 text-fg-subtle transition-colors hover:bg-surface-hover hover:text-fg disabled:pointer-events-none disabled:opacity-30"
                      aria-label={t("Move up")}
                      title={t("Move up")}
                    >
                      <ArrowUp size={14} />
                    </button>
                    <button
                      onClick={() => move(index, 1)}
                      disabled={index === links.length - 1 || reordering}
                      className="rounded p-1.5 text-fg-subtle transition-colors hover:bg-surface-hover hover:text-fg disabled:pointer-events-none disabled:opacity-30"
                      aria-label={t("Move down")}
                      title={t("Move down")}
                    >
                      <ArrowDown size={14} />
                    </button>
                  </div>
                  <label className="flex shrink-0 items-center gap-2 text-xs text-fg-muted">
                    <Checkbox
                      checked={link.isActive}
                      onChange={(e) => updateMutation.mutate({ id: link.id, isActive: e.target.checked })}
                    />
                    <span className="max-sm:sr-only"><UiText>Active</UiText></span>
                  </label>
                  <button onClick={() => handleDelete(link)} className="shrink-0 text-fg-subtle hover:text-danger-fg" aria-label={t("Delete")}>
                    <Trash2 size={14} />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <Modal open={showCreate} onClose={() => setShowCreate(false)} title="Add social link">
        {formError && <p className="mb-3 text-sm text-danger-fg">{formError}</p>}
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div>
            <Label htmlFor="platform">Platform</Label>
            <Select id="platform" {...register("platform")}>
              {Object.entries(SOCIAL_PLATFORM_META).map(([value, meta]) => (
                <option key={value} value={value}>
                  {t(meta.label)}
                </option>
              ))}
            </Select>
          </div>
          {platform === "OTHER" && (
            <div>
              <Label htmlFor="label">Label</Label>
              <Input id="label" placeholder="e.g. Pinterest" {...register("label")} />
              {errors.label && <p className="ui-field-error">{errors.label.message}</p>}
            </div>
          )}
          <div>
            <Label htmlFor="url">URL</Label>
            <Input
              id="url"
              placeholder={platform === "WHATSAPP" ? "https://wa.me/8801XXXXXXXXX" : "https://…"}
              {...register("url")}
            />
            {errors.url && <p className="ui-field-error">{errors.url.message}</p>}
          </div>
          <label className="flex items-center gap-2 text-sm text-fg">
            <Checkbox {...register("isActive")} defaultChecked />
            <UiText>Show on storefront</UiText>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setShowCreate(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="brass" disabled={isSubmitting}>
              {isSubmitting ? "Saving…" : "Add link"}
            </Button>
          </div>
        </form>
      </Modal>
      {confirmDialog}
    </ListPage>
  );
}
