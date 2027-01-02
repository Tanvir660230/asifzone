"use client";

import { useState } from "react";
import type { UseFormReturn } from "react-hook-form";
import { NO_SIZE_VALUE, type CreateProductInput } from "@clothing-brand/shared";
import { Checkbox } from "@/components/ui/checkbox";
import { Select } from "@/components/ui/select";
import { SegmentedControl } from "@/components/ui/tabs";
import { UiText } from "@/components/ui/ui-text";

type Mode = "selling" | "all" | "some";
/** How one size sells: by the product's rule, only what is on the shelf, or not at all. */
type SizeRule = "selling" | "left" | "sold";

type FormVariant = NonNullable<CreateProductInput["variants"]>[number];
const ruleOf = (v: Pick<FormVariant, "markedSoldOut" | "stockPolicy">): SizeRule => (v.markedSoldOut ? "sold" : v.stockPolicy === "TRACKED" ? "left" : "selling");

/** "6ml" / "Black" / "6ml · Black" — only the options that differ between the variants — else the SKU, else its position. */
function variantName(v: { size?: string; color?: string | null; sku?: string }, index: number, differs: { size: boolean; color: boolean }) {
  const parts = [differs.size && v.size && v.size !== NO_SIZE_VALUE ? v.size : null, differs.color ? v.color || null : null].filter(Boolean);
  return parts.length ? parts.join(" · ") : v.sku || `Variant ${index + 1}`;
}

/** What shoppers see for a size that sells only what is left. */
const leftNow = (stock: number) => (stock > 0 ? `${stock} left — on sale` : "None left — sold out");

/** "Show as sold out" — take the whole product, or only some variants (the 6ml while the 12ml sells), off sale while
 * the stock stays as it is. Shoppers see it sold out and checkout refuses it; turning it back on sells the same stock.
 * A product bought to order (shared `boughtToOrder`: sells past its shelf) has a third way per size: "Sell what's
 * left" — on sale while a piece is on the shelf, sold out at zero, back on sale by itself when one is returned or counted. */
export function SoldOutField({ form, boughtToOrder = false }: { form: UseFormReturn<CreateProductInput>; boughtToOrder?: boolean }) {
  const productMarked = form.watch("markedSoldOut") === true;
  const variants = form.watch("variants") ?? [];
  const trackInventory = form.watch("trackInventory") !== false;
  const canSellLeft = boughtToOrder && trackInventory;
  const [mode, setMode] = useState<Mode>(() => (productMarked ? "all" : variants.some((v) => v.markedSoldOut || (canSellLeft && v.stockPolicy === "TRACKED")) ? "some" : "selling"));
  const showSome = variants.length > 1 || canSellLeft || mode === "some";
  const differs = { size: new Set(variants.map((v) => v.size)).size > 1, color: new Set(variants.map((v) => v.color)).size > 1 };

  function apply(next: Mode) {
    const opts = { shouldDirty: true } as const;
    // "Whole product" lives on the product; "Only some" on the variants — the other one is cleared so the two never mix.
    form.setValue("markedSoldOut", next === "all", opts);
    variants.forEach((v, i) => {
      if (next !== "some" && v.markedSoldOut) form.setValue(`variants.${i}.markedSoldOut`, false, opts);
      if (next === "selling" && canSellLeft && v.stockPolicy === "TRACKED") form.setValue(`variants.${i}.stockPolicy`, null, opts);
    });
    setMode(next);
  }

  function setRule(i: number, rule: SizeRule) {
    const opts = { shouldDirty: true } as const;
    form.setValue(`variants.${i}.markedSoldOut`, rule === "sold", opts);
    form.setValue(`variants.${i}.stockPolicy`, rule === "left" ? "TRACKED" : null, opts);
  }

  const options = [
    { value: "selling" as const, label: "On sale", testId: "sold-out-selling" },
    { value: "all" as const, label: variants.length > 1 && !canSellLeft ? "Whole product sold out" : "Sold out", testId: "sold-out-all" },
    ...(showSome ? [{ value: "some" as const, label: canSellLeft ? "By size" : "Only some", testId: "sold-out-some" }] : []),
  ];

  return (
    <div className="space-y-3">
      <SegmentedControl aria-label="Show as sold out" size="md" value={mode} onChange={apply} options={options} />

      {mode === "some" && canSellLeft && (
        <ul className="ui-inset divide-y divide-line" data-testid="sold-out-sizes">
          {variants.map((v, i) => {
            const rule = ruleOf(v);
            const name = variantName(v, i, differs);
            return (
              <li key={v.id ?? i} className="flex items-center gap-3 px-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-fg">{name}</p>
                  <p className="text-xs tabular-nums text-fg-muted"><UiText>{rule === "left" ? leftNow(v.stock ?? 0) : `${v.stock ?? 0} in stock`}</UiText></p>
                </div>
                <Select className="w-44 shrink-0" aria-label={`${name} — sells`} value={rule} onChange={(e) => setRule(i, e.target.value as SizeRule)} data-testid={`size-rule-${v.sku || i}`}>
                  <option value="selling"><UiText>On sale</UiText></option>
                  <option value="left"><UiText>Sell what&rsquo;s left</UiText></option>
                  <option value="sold"><UiText>Sold out</UiText></option>
                </Select>
              </li>
            );
          })}
        </ul>
      )}

      {mode === "some" && !canSellLeft && (
        <fieldset className="ui-inset space-y-2 p-3" data-testid="sold-out-variants">
          <legend className="px-1 text-xs text-fg-muted"><UiText>Tick the variants to show as sold out</UiText></legend>
          {variants.map((v, i) => (
            <label key={v.id ?? i} className="flex min-h-9 items-center gap-2.5 text-sm text-fg">
              <Checkbox checked={v.markedSoldOut === true} onChange={(e) => form.setValue(`variants.${i}.markedSoldOut`, e.target.checked, { shouldDirty: true })} />
              <span className="flex-1">{variantName(v, i, differs)}</span>
              {trackInventory && <span className="text-xs tabular-nums text-fg-muted"><UiText>{v.stock ?? 0} in stock</UiText></span>}
            </label>
          ))}
        </fieldset>
      )}

      {mode === "some" && canSellLeft ? (
        <p className="text-xs text-fg-muted">
          <UiText><span className="font-medium text-fg"><UiText>Sell what&rsquo;s left</UiText></span> is for a size that won&rsquo;t be made again: it stays on sale while a piece is on the shelf, shows sold out
          at zero, and comes back by itself when a return or a count adds one. <span className="font-medium text-fg"><UiText>Sold out</UiText></span> hides it even with stock on the shelf.</UiText>
        </p>
      ) : (
        <p className="text-xs text-fg-muted">
          <UiText>Customers see it as sold out and can&rsquo;t order it, even with stock left. The stock count doesn&rsquo;t change — switch back to
          &ldquo;On sale&rdquo; and the same stock sells again. Customers who asked to be told when it&rsquo;s back are emailed then.</UiText>
        </p>
      )}
    </div>
  );
}
