"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, CreditCard, Plus, Trash2 } from "lucide-react";
import { createPaymentMethodSchema, type CreatePaymentMethodInput, type PaymentMethodOption } from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Modal } from "@/components/ui/modal";
import { ListPage } from "@/components/admin/patterns/list-page";
import { useConfirmDialog } from "@/components/ui/confirm-dialog";
import { ImageUploadField } from "@/components/admin/image-upload-field";
import { toast } from "@/components/ui/toast";
import * as paymentMethodsApi from "@/lib/api/payment-methods";
import * as settingsApi from "@/lib/api/settings";
import { ApiError } from "@/lib/api-client";
import { resolveImageUrl } from "@/lib/image-url";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/empty-state";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

const QUERY_KEY = ["admin-payment-methods"];
const SETTINGS_QUERY_KEY = ["settings"];

export default function PaymentMethodsPage() {
  const t = useUiWords();
  const queryClient = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: QUERY_KEY, queryFn: paymentMethodsApi.listPaymentMethods });
  const { data: settingsData } = useQuery({ queryKey: SETTINGS_QUERY_KEY, queryFn: settingsApi.getSettings });
  const [showCreate, setShowCreate] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [combinedImageError, setCombinedImageError] = useState<string | null>(null);
  const { confirm, dialog: confirmDialog } = useConfirmDialog();

  const invalidate = () => queryClient.invalidateQueries({ queryKey: QUERY_KEY });

  const combinedImageUrl = settingsData?.settings.paymentMethodsImageUrl ?? null;
  const updateCombinedImageMutation = useMutation({ meta: { reportedByCaller: true },
    mutationFn: settingsApi.updateSettings,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: SETTINGS_QUERY_KEY }),
  });

  /** The combined image is saved as soon as it's uploaded (or removed) — it has no form of its own. */
  async function saveCombinedImage(url: string) {
    setCombinedImageError(null);
    try {
      await updateCombinedImageMutation.mutateAsync({ paymentMethodsImageUrl: url || null });
      if (url) toast.success("Combined payment image saved");
    } catch (err) {
      setCombinedImageError(err instanceof ApiError ? err.message : "Failed to save the image");
    }
  }

  const createMutation = useMutation({ meta: { reportedByCaller: true }, mutationFn: paymentMethodsApi.createPaymentMethod, onSuccess: invalidate });
  const updateMutation = useMutation({
    mutationFn: ({ id, ...input }: { id: string } & Parameters<typeof paymentMethodsApi.updatePaymentMethod>[1]) =>
      paymentMethodsApi.updatePaymentMethod(id, input),
    onSuccess: invalidate,
  });
  const deleteMutation = useMutation({ meta: { reportedByCaller: true },
    mutationFn: paymentMethodsApi.deletePaymentMethod,
    onSuccess: () => {
      invalidate();
      toast.success("Payment method deleted");
    },
  });
  const reorderMutation = useMutation({
    mutationFn: paymentMethodsApi.reorderPaymentMethods,
    onSuccess: invalidate,
    onError: () => toast.error("Couldn't reorder payment methods — try again"),
  });

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CreatePaymentMethodInput>({
    resolver: zodResolver(createPaymentMethodSchema),
    defaultValues: { name: "", logoUrl: null, isActive: true, sortOrder: 0 },
  });
  const logoUrl = watch("logoUrl");

  const methods = data?.methods ?? [];


  async function onSubmit(values: CreatePaymentMethodInput) {
    setFormError(null);
    try {
      await createMutation.mutateAsync({ ...values, sortOrder: methods.length });
      setShowCreate(false);
      reset({ name: "", logoUrl: null, isActive: true, sortOrder: 0 });
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : "Failed to add payment method");
    }
  }

  async function handleDelete(method: PaymentMethodOption) {
    if (!(await confirm(fill(t("Remove {name}?"), { name: method.name })))) return;
    await deleteMutation.mutateAsync(method.id);
  }

  function move(index: number, direction: -1 | 1) {
    const target = methods[index + direction];
    const current = methods[index];
    if (!target || !current) return;
    // One atomic request for both swapped rows — previously two separate PATCH calls, so a
    // failure of the second after the first succeeded could leave sort order corrupted with no
    // rollback or error surfaced.
    reorderMutation.mutate({
      items: [
        { id: current.id, sortOrder: target.sortOrder },
        { id: target.id, sortOrder: current.sortOrder },
      ],
    });
  }

  return (
    <ListPage
      title="Payment methods"
      action={
        <Button variant="brass" onClick={() => setShowCreate(true)}>
          <Plus size={16} /> Add method
        </Button>
      }
    >
      <p data-page-intro="" className="mb-6 text-sm text-fg-muted">
        <UiText>Show payment logos two ways: upload one combined image with everything already laid out, or add each logo
        separately below for individual control (reordering, toggling one on/off).</UiText>
      </p>

      <div className="ui-card mb-6 p-5">
        <h2 className="mb-1 text-sm font-medium text-fg"><UiText>Combined image</UiText></h2>
        <p className="mb-4 text-xs text-fg-muted">
          <UiText>One image with all your payment logos already arranged — quicker than uploading each logo one by one. When
          set, this replaces the list below everywhere on the site.</UiText>
        </p>
        <ImageUploadField
          label="Image"
          upload={settingsApi.uploadPaymentMethodsImage}
          value={combinedImageUrl}
          onChange={saveCombinedImage}
          frame="logo"
          uploadLabel="Upload combined image"
        />
        {combinedImageError && <p className="mt-2 text-xs text-danger-fg"><UiText>{combinedImageError}</UiText></p>}
      </div>

      <h2 className="mb-1 text-sm font-medium text-fg"><UiText>Individual logos</UiText></h2>
      <p className="mb-4 text-xs text-fg-muted">
        <UiText>Ignored while a combined image (above) is set. Only active methods appear on the site — keep logos roughly
        the same aspect ratio, since they&rsquo;re all displayed at a fixed height.</UiText>
      </p>

      <div className="ui-card overflow-hidden">
        {isLoading && (
          <div className="space-y-2 p-6 max-sm:px-4 max-sm:py-5">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        )}
        {isError && <ErrorState title="Payment methods couldn't be loaded" onRetry={() => void refetch()} />}
        {!isLoading && !isError && methods.length === 0 && (
          <p className="p-6 text-sm text-fg-subtle max-sm:px-4 max-sm:py-5"><UiText>No payment methods yet — add one to show its logo on the site.</UiText></p>
        )}
        {methods.length > 0 && (
          <ul className="divide-y divide-line-subtle">
            {methods.map((method, index) => (
              <li key={method.id} className="flex items-center gap-4 px-4 py-3">
                <span className="flex h-9 w-14 shrink-0 items-center justify-center rounded border border-line bg-white">
                  {method.logoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={resolveImageUrl(method.logoUrl)} alt="" className="h-full w-full object-contain p-1" />
                  ) : (
                    <CreditCard size={16} className="text-line-strong" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-fg">{method.name}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    onClick={() => move(index, -1)}
                    disabled={index === 0 || reorderMutation.isPending}
                    className="rounded p-1.5 text-fg-subtle transition-colors hover:bg-surface-hover hover:text-fg disabled:pointer-events-none disabled:opacity-30"
                    aria-label={t("Move up")}
                    title={t("Move up")}
                  >
                    <ArrowUp size={14} />
                  </button>
                  <button
                    onClick={() => move(index, 1)}
                    disabled={index === methods.length - 1 || reorderMutation.isPending}
                    className="rounded p-1.5 text-fg-subtle transition-colors hover:bg-surface-hover hover:text-fg disabled:pointer-events-none disabled:opacity-30"
                    aria-label={t("Move down")}
                    title={t("Move down")}
                  >
                    <ArrowDown size={14} />
                  </button>
                </div>
                <label className="flex shrink-0 items-center gap-2 text-xs text-fg-muted">
                  <Checkbox
                    checked={method.isActive}
                    onChange={(e) => updateMutation.mutate({ id: method.id, isActive: e.target.checked })}
                  />
                  <UiText>Active</UiText>
                </label>
                <button
                  onClick={() => handleDelete(method)}
                  className="shrink-0 text-fg-subtle hover:text-danger-fg"
                  aria-label={t("Delete")}
                  title={t("Delete")}
                >
                  <Trash2 size={14} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <Modal open={showCreate} onClose={() => setShowCreate(false)} title="Add payment method">
        {formError && <p className="mb-3 text-sm text-danger-fg"><UiText>{formError}</UiText></p>}
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div>
            <Label htmlFor="name">Name</Label>
            <Input id="name" placeholder="e.g. bKash" {...register("name")} />
            {errors.name && <p className="ui-field-error"><UiText>{errors.name.message}</UiText></p>}
          </div>

          <input type="hidden" {...register("logoUrl")} />
          <ImageUploadField
            label="Logo"
            upload={paymentMethodsApi.uploadPaymentMethodLogo}
            value={logoUrl}
            onChange={(url) => setValue("logoUrl", url || null, { shouldValidate: true })}
            frame="logo"
            uploadLabel="Upload logo"
          />

          <label className="flex items-center gap-2 text-sm text-fg">
            <Checkbox {...register("isActive")} defaultChecked />
            <UiText>Show on storefront</UiText>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setShowCreate(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="brass" disabled={isSubmitting}>
              {isSubmitting ? "Saving…" : "Add method"}
            </Button>
          </div>
        </form>
      </Modal>
      {confirmDialog}
    </ListPage>
  );
}
