"use client";

import { useEffect, useState, type ChangeEvent } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import {
  createCouponSchema,
  DEFAULT_ROUNDING_POLICY,
  evaluateCoupon,
  fromMajor,
  toMajor,
  type Coupon,
  type CreateCouponInput,
} from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { Modal } from "@/components/ui/modal";
import { ProductPicker } from "@/components/admin/product-picker";
import * as categoriesApi from "@/lib/api/categories";
import { formatPrice, storeCurrencyCode, storeCurrencySymbol } from "@/lib/format";
import { ApiError } from "@/lib/api-client";
import { UiText, useUiWords } from "@/components/ui/ui-text";

interface CouponFormProps {
  open: boolean;
  onClose: () => void;
  title: string;
  submitLabel: string;
  /** Prefills the form — from an existing coupon when editing, or a modified copy when duplicating. */
  seed?: Coupon | null;
  onSubmit: (values: CreateCouponInput) => Promise<void>;
}

function toDateInputValue(iso?: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** RHF's `reset()` sets a native `<input type="date">`'s DOM value directly, which only accepts a
 * "YYYY-MM-DD" string — not a Date object — so startsAt/expiresAt are kept as date-input strings in
 * form state the whole time; zod's `coerce.date()` turns them back into real Dates during submit
 * validation (see createCouponSchema). Hence the loose cast: this shape only matches CreateCouponInput
 * once the resolver has run. */
function toFormValues(coupon?: Coupon | null): CreateCouponInput {
  return {
    code: coupon?.code ?? "",
    type: coupon?.type ?? "PERCENTAGE",
    value: coupon?.value !== undefined && coupon?.value !== null ? Number(coupon.value) : undefined,
    scope: coupon?.scope ?? "ALL_PRODUCTS",
    productIds: coupon?.products.map((p) => p.productId) ?? [],
    categoryIds: coupon?.categories.map((c) => c.categoryId) ?? [],
    minOrderAmount: coupon?.minOrderAmount !== null && coupon?.minOrderAmount !== undefined ? Number(coupon.minOrderAmount) : undefined,
    maxDiscountAmount:
      coupon?.maxDiscountAmount !== null && coupon?.maxDiscountAmount !== undefined ? Number(coupon.maxDiscountAmount) : undefined,
    minQuantity: coupon?.minQuantity ?? undefined,
    usageLimit: coupon?.usageLimit ?? undefined,
    perCustomerLimit: coupon?.perCustomerLimit ?? undefined,
    firstOrderOnly: coupon?.firstOrderOnly ?? false,
    startsAt: toDateInputValue(coupon?.startsAt) as unknown as Date | undefined,
    expiresAt: toDateInputValue(coupon?.expiresAt) as unknown as Date | undefined,
    description: coupon?.description ?? undefined,
    isActive: coupon?.isActive ?? true,
  };
}

export function CouponForm({ open, onClose, title, submitLabel, seed, onSubmit }: CouponFormProps) {
  const t = useUiWords();
  const [error, setError] = useState<string | null>(null);
  const [products, setProducts] = useState<Array<{ id: string; name: string }>>([]);
  const [categoryIds, setCategoryIds] = useState<string[]>([]);

  const { data: categoriesData } = useQuery({
    queryKey: ["admin-categories-flat"],
    queryFn: () => categoriesApi.listCategories(),
    enabled: open,
  });

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CreateCouponInput>({
    resolver: zodResolver(createCouponSchema),
    defaultValues: toFormValues(seed),
  });

  // The same modal instance is reused for create/edit/duplicate — reseed the form (and the picker
  // state RHF can't own directly) every time it's opened against a (possibly different) coupon.
  useEffect(() => {
    if (!open) return;
    reset(toFormValues(seed));
    setProducts(seed?.products.map((p) => ({ id: p.productId, name: p.product?.name ?? p.productId })) ?? []);
    setCategoryIds(seed?.categories.map((c) => c.categoryId) ?? []);
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, seed]);

  const type = watch("type");
  const scope = watch("scope");
  const value = watch("value");
  const maxDiscountAmount = watch("maxDiscountAmount");
  const minOrderAmount = watch("minOrderAmount");

  useEffect(() => {
    if (type === "FREE_SHIPPING") setValue("value", null);
  }, [type, setValue]);

  useEffect(() => {
    setValue("productIds", products.map((p) => p.id));
  }, [products, setValue]);

  useEffect(() => {
    setValue("categoryIds", categoryIds);
  }, [categoryIds, setValue]);

  async function submit(values: CreateCouponInput) {
    setError(null);
    try {
      await onSubmit(values);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save coupon");
    }
  }

  const sampleSubtotal = Math.max(Number(minOrderAmount) || 1000, 100);
  let previewLine: string | null = null;
  if (type === "FREE_SHIPPING") {
    previewLine = "Waives the shipping fee at checkout.";
  } else if (value && value > 0) {
    // Illustration only, but computed by the one coupon engine (no second discount formula in the UI).
    const sample = fromMajor(String(sampleSubtotal), storeCurrencyCode());
    const result = evaluateCoupon(
      {
        id: "preview", code: "PREVIEW", type, value, scope: "ALL_PRODUCTS", productIds: [], categoryIds: [],
        minOrderAmount: null, maxDiscountAmount: maxDiscountAmount ? fromMajor(String(maxDiscountAmount), storeCurrencyCode()) : null,
        minQuantity: null, usageLimit: null, usedCount: 0, perCustomerLimit: null, firstOrderOnly: false,
        startsAt: null, expiresAt: null, isActive: true, deleted: false,
      },
      [{ key: "sample", productId: "sample", categoryId: "sample", quantity: 1, amount: sample }],
      {},
      { now: new Date(), customerRedemptions: null, customerPriorOrders: null },
      storeCurrencyCode(),
      DEFAULT_ROUNDING_POLICY,
    );
    const previewDiscount = result.ok ? toMajor(result.discount) : 0;
    const scopeNote = scope === "ALL_PRODUCTS" ? "" : " of eligible items";
    previewLine = `On a ${formatPrice(sampleSubtotal)} order${scopeNote}: ${formatPrice(previewDiscount)} off`;
  }

  return (
    <Modal open={open} onClose={onClose} title={title} widthClassName="max-w-3xl">
      {error && <p className="mb-3 text-sm text-danger-fg"><UiText>{error}</UiText></p>}
      <form onSubmit={handleSubmit(submit)} className="space-y-6 max-sm:space-y-4">
        <section className="space-y-4">
          <h3 className="ui-group-label"><UiText>Basics</UiText></h3>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label htmlFor="code">Code</Label>
              <Input id="code" placeholder="EID2026" {...register("code")} />
              {errors.code && <p className="ui-field-error"><UiText>{errors.code.message}</UiText></p>}
            </div>
            <div>
              <Label htmlFor="type">Type</Label>
              <Select id="type" {...register("type")}>
                <option value="PERCENTAGE"><UiText>Percentage off</UiText></option>
                <option value="FIXED"><UiText>Fixed amount off</UiText></option>
                <option value="FREE_SHIPPING"><UiText>Free shipping</UiText></option>
              </Select>
            </div>
          </div>
          {type !== "FREE_SHIPPING" && (
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label htmlFor="value">{type === "PERCENTAGE" ? "Percentage (%)" : `Amount (${storeCurrencySymbol()})`}</Label>
                <Input id="value" type="number" step="0.01" {...register("value", { valueAsNumber: true })} />
                {errors.value && <p className="ui-field-error"><UiText>{errors.value.message}</UiText></p>}
              </div>
              <div>
                <Label htmlFor="maxDiscountAmount">Max discount cap (optional)</Label>
                <Input id="maxDiscountAmount" type="number" step="0.01" {...register("maxDiscountAmount", { valueAsNumber: true })} />
              </div>
            </div>
          )}
          <div>
            <Label htmlFor="description">Internal note (optional, admin-only)</Label>
            <Textarea id="description" rows={2} placeholder="e.g. Eid campaign, agreed with supplier X" {...register("description")} />
          </div>
          {previewLine && (
            <p className="rounded-lg bg-success-soft px-3 py-2 text-xs text-success-fg"><UiText>{previewLine}</UiText></p>
          )}
        </section>

        <section className="space-y-4 border-t border-line-subtle pt-4">
          <h3 className="ui-group-label"><UiText>Discount rules</UiText></h3>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label htmlFor="minOrderAmount">Min order amount (optional)</Label>
              <Input id="minOrderAmount" type="number" step="0.01" {...register("minOrderAmount", { valueAsNumber: true })} />
            </div>
            <div>
              <Label htmlFor="minQuantity">Min eligible items (optional)</Label>
              <Input id="minQuantity" type="number" {...register("minQuantity", { valueAsNumber: true })} />
            </div>
            <div>
              <Label htmlFor="usageLimit">Total usage limit (optional)</Label>
              <Input id="usageLimit" type="number" {...register("usageLimit", { valueAsNumber: true })} />
            </div>
            <div>
              <Label htmlFor="perCustomerLimit">Per-customer limit (optional)</Label>
              <Input id="perCustomerLimit" type="number" {...register("perCustomerLimit", { valueAsNumber: true })} />
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm text-fg">
            <Checkbox {...register("firstOrderOnly")} />
            <UiText>Only valid on a customer&rsquo;s first order</UiText>
          </label>
        </section>

        <section className="space-y-4 border-t border-line-subtle pt-4">
          <h3 className="ui-group-label"><UiText>Scheduling</UiText></h3>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label htmlFor="startsAt">Starts (optional)</Label>
              <Input id="startsAt" type="date" {...register("startsAt")} />
            </div>
            <div>
              <Label htmlFor="expiresAt">Expires (optional)</Label>
              <Input id="expiresAt" type="date" {...register("expiresAt")} />
            </div>
          </div>
          {errors.expiresAt && <p className="text-xs text-danger-fg"><UiText>{errors.expiresAt.message}</UiText></p>}
        </section>

        <section className="space-y-4 border-t border-line-subtle pt-4">
          <h3 className="ui-group-label"><UiText>Applies to</UiText></h3>
          <Select
            {...register("scope", {
              // Switching away from a scoped option must drop the now-hidden picker's selection —
              // otherwise it stays in form state invisibly and can be submitted alongside a scope
              // that no longer shows any UI for editing it.
              onChange: (e: ChangeEvent<HTMLSelectElement>) => {
                const next = e.target.value;
                if (next !== "SPECIFIC_PRODUCTS") setProducts([]);
                if (next !== "SPECIFIC_CATEGORIES") setCategoryIds([]);
              },
            })}
          >
            <option value="ALL_PRODUCTS"><UiText>All products</UiText></option>
            <option value="SPECIFIC_PRODUCTS"><UiText>Specific products</UiText></option>
            <option value="SPECIFIC_CATEGORIES"><UiText>Specific categories</UiText></option>
          </Select>
          {scope === "SPECIFIC_PRODUCTS" && <ProductPicker selected={products} onChange={setProducts} />}
          {scope === "SPECIFIC_CATEGORIES" && (
            <div className="ui-inset max-h-48 overflow-y-auto p-3">
              {categoriesData?.categories.length ? (
                <div className="grid grid-cols-2 gap-2">
                  {categoriesData.categories.map((c) => (
                    <label key={c.id} className="flex items-center gap-2 text-sm text-fg">
                      <Checkbox
                        checked={categoryIds.includes(c.id)}
                        onChange={(e) =>
                          setCategoryIds((prev) => (e.target.checked ? [...prev, c.id] : prev.filter((id) => id !== c.id)))
                        }
                      />
                      {c.name}
                    </label>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-fg-subtle"><UiText>No categories yet.</UiText></p>
              )}
            </div>
          )}
        </section>

        <section className="space-y-3 border-t border-line-subtle pt-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-fg"><UiText>Active</UiText></p>
              <p className="text-xs text-fg-muted"><UiText>Inactive coupons can&rsquo;t be redeemed, even if the code is known.</UiText></p>
            </div>
            <Switch checked={watch("isActive")} onChange={(checked) => setValue("isActive", checked)} aria-label={t("Active")} />
          </div>
        </section>

        <div className="flex justify-end gap-2 border-t border-line-subtle pt-4">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="brass" disabled={isSubmitting}>
            {isSubmitting ? "Saving…" : submitLabel}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
