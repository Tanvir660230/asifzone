"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { Ruler } from "lucide-react";
import { formatHeight, isAvailable, maxSellableQuantity, profileAsksBelly, recommendSize, type FitProfile, type Product, type SizeAssist } from "@clothing-brand/shared";
import * as productsApi from "@/lib/api/products";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

/*
 * Size check on a phone / chat order. Most returned jackets were entered here by staff, with the size guessed on the
 * call (Tahafi, 2026-11-30: 20 of 26 returns). Ask height and weight, and the product's own "Find my size" table — the
 * one the website uses — names the size; a line picked smaller than that is flagged, with a one-tap swap. The answers
 * ride along with the order (sizeAssist, by: "staff") so the size report can learn from them.
 * Renders nothing for products without a fit profile.
 */

export interface SizeCheckLine {
  variantId: string;
  productId: string;
  productName: string;
  size: string;
  color: string;
}

export interface SizeSwapOption {
  variantId: string;
  size: string;
  maxQuantity: number;
}

interface StaffSizeCheckProps {
  lines: SizeCheckLine[];
  onSwap: (line: SizeCheckLine, to: SizeSwapOption) => void;
  /** The snapshot to save with the order (single sized line only), or undefined. */
  onAssist: (assist: SizeAssist | undefined) => void;
}

const FEET = [4, 5, 6, 7];
const INCHES = Array.from({ length: 12 }, (_, i) => i);

export function StaffSizeCheck({ lines, onSwap, onAssist }: StaffSizeCheckProps) {
  const say = useUiWords();
  const ids = { feet: useId(), inches: useId(), weight: useId() };
  const [products, setProducts] = useState<Record<string, { fit: FitProfile | null; product: Product | null }>>({});
  const fits = useMemo(() => Object.fromEntries(Object.entries(products).map(([id, v]) => [id, v.fit])), [products]);
  const [feet, setFeet] = useState<number | null>(null);
  const [inches, setInches] = useState<number | null>(null);
  const [weight, setWeight] = useState("");
  const [fullerBelly, setFullerBelly] = useState(false);
  const [overLayer, setOverLayer] = useState(false);

  // Each product's fit profile, once (the order form's product list doesn't carry it).
  const productIds = [...new Set(lines.map((l) => l.productId).filter(Boolean))];
  useEffect(() => {
    const missing = productIds.filter((id) => !(id in products));
    if (missing.length === 0) return;
    let active = true;
    void Promise.all(
      missing.map((id) =>
        productsApi
          .getProduct(id)
          .then(({ product }) => [id, { product, fit: product.resolved?.sizeGuide.chart?.fit?.enabled ? product.resolved.sizeGuide.chart.fit : null }] as const)
          .catch(() => [id, { product: null, fit: null }] as const),
      ),
    ).then((pairs) => active && setProducts((prev) => ({ ...prev, ...Object.fromEntries(pairs) })));
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productIds.join(",")]);

  const sized = lines.filter((l) => fits[l.productId]);

  /** The same product and colour in `size`, when it can be sold now. */
  function swapTarget(line: SizeCheckLine, size: string): SizeSwapOption | null {
    const product = products[line.productId]?.product;
    const v = product?.variants.find((x) => (x.sizeLabel ?? x.size).toUpperCase() === size.toUpperCase() && x.color === line.color);
    if (!product || !v) return null;
    const forSale = v.sellable ?? v.stock;
    if (!isAvailable(product.trackInventory, forSale)) return null;
    return { variantId: v.id, size: v.sizeLabel ?? v.size, maxQuantity: maxSellableQuantity(product.trackInventory, forSale) };
  }
  const weightKg = Number(weight);
  const answers =
    feet !== null && inches !== null && weight.trim() !== "" && Number.isFinite(weightKg) ? { heightIn: feet * 12 + inches, weightKg, fullerBelly, overLayer } : null;

  const checks = useMemo(
    () =>
      sized.map((line) => {
        const fit = fits[line.productId]!;
        const result = answers ? recommendSize(fit, answers) : null;
        const want = result?.status === "ok" ? result.size : null;
        const at = (s: string) => fit.sizes.findIndex((x) => x.toUpperCase() === s.toUpperCase());
        const verdict = !want ? null : at(line.size) === -1 ? "unknown" : at(line.size) < at(want) ? "smaller" : at(line.size) > at(want) ? "bigger" : "match";
        return { line, fit, result, want, verdict };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [JSON.stringify(sized), JSON.stringify(answers), fits],
  );

  const asksBelly = checks.some((c) => profileAsksBelly(c.fit));

  // Kept with the order when it has exactly one sized line (the same rule as the shopper's finder snapshot).
  const single = lines.length === 1 && checks.length === 1 ? checks[0]! : null;
  const assist: SizeAssist | undefined =
    single && answers && single.want
      ? {
          heightIn: answers.heightIn,
          weightKg: answers.weightKg,
          chestIn: null,
          usualSize: null,
          overLayer,
          fullerBelly: asksBelly && fullerBelly,
          by: "staff",
          heightUnit: "ft-in",
          weightUnit: "kg",
          recommended: single.want,
          chosen: single.line.size,
          accepted: single.verdict === "match",
        }
      : undefined;
  const assistKey = JSON.stringify(assist ?? null);
  useEffect(() => {
    onAssist(assist);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assistKey]);

  if (sized.length === 0) return null;

  return (
    <section className="ui-card mt-4 p-4" aria-labelledby={`${ids.weight}-title`} data-testid="staff-size-check">
      <div className="mb-3">
        <div className="flex items-center gap-2">
          <Ruler size={15} className="text-fg-subtle" aria-hidden="true" />
          <h3 id={`${ids.weight}-title`} className="ui-subheading whitespace-nowrap">
            <UiText>Size check</UiText>
          </h3>
        </div>
        <p className="mt-0.5 text-xs text-fg-muted"><UiText>Ask height and weight on the call. Most returns were sized too small.</UiText></p>
      </div>

      <div className="grid grid-cols-3 gap-2">
        <div>
          <Label htmlFor={ids.feet}>Feet</Label>
          <Select id={ids.feet} value={feet ?? ""} onChange={(e) => { setFeet(e.target.value === "" ? null : Number(e.target.value)); if (inches === null) setInches(0); }} data-testid="size-check-feet">
            <option value="">—</option>
            {FEET.map((f) => <option key={f} value={f}><UiText>{f} ft</UiText></option>)}
          </Select>
        </div>
        <div>
          <Label htmlFor={ids.inches}>Inches</Label>
          <Select id={ids.inches} value={inches ?? ""} onChange={(e) => setInches(e.target.value === "" ? null : Number(e.target.value))} data-testid="size-check-inches">
            <option value="">—</option>
            {INCHES.map((i) => <option key={i} value={i}><UiText>{i} in</UiText></option>)}
          </Select>
        </div>
        <div>
          <Label htmlFor={ids.weight}>Weight (kg)</Label>
          <Input
            id={ids.weight}
            inputMode="decimal"
            autoComplete="off"
            placeholder="65"
            value={weight}
            onChange={(e) => setWeight(e.target.value.replace(/[০-৯]/g, (d) => String("০১২৩৪৫৬৭৮৯".indexOf(d))).replace(/[^\d.]/g, "").slice(0, 5))}
            className="tabular-nums"
            data-testid="size-check-weight"
          />
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm text-fg">
        {asksBelly && (
          <label className="flex min-h-9 items-center gap-2">
            <Checkbox checked={fullerBelly} onChange={(e) => setFullerBelly(e.target.checked)} data-testid="size-check-belly" />
            <UiText>Fuller stomach (ask: “পেটের দিকটা একটু ভারী?”)</UiText>
          </label>
        )}
        <label className="flex min-h-9 items-center gap-2">
          <Checkbox checked={overLayer} onChange={(e) => setOverLayer(e.target.checked)} />
          <UiText>Over a panjabi</UiText>
        </label>
      </div>

      <div className="mt-3 space-y-2" aria-live="polite">
        {!answers && <p className="text-xs text-fg-subtle"><UiText>The size appears once height and weight are in.</UiText></p>}
        {answers &&
          checks.map(({ line, result, want, verdict }) => {
            const key = line.variantId;
            if (!result || result.status === "invalid") return <p key={key} className="text-xs text-danger-fg"><UiText>Check the height and weight.</UiText></p>;
            if (result.status === "too-large")
              return (
                <p key={key} className="rounded-md bg-warning-soft px-3 py-2 text-xs text-warning-fg">
                  <UiText>{line.productName}: past the largest size — ask the owner before sending.</UiText>
                </p>
              );
            const swap = verdict === "smaller" && want ? swapTarget(line, want) : null;
            const alt = result.alternative?.kind === "looser" ? result.alternative.size : null;
            return (
              <div
                key={key}
                className={cn(
                  "flex flex-wrap items-center justify-between gap-2 rounded-md px-3 py-2 text-xs",
                  verdict === "smaller" ? "bg-danger-soft text-danger-fg" : verdict === "match" ? "bg-success-soft text-success-fg" : "bg-accent/[0.04] text-fg",
                )}
                data-testid="size-check-result"
                data-verdict={verdict ?? ""}
              >
                <span>
                  <span className="font-semibold">
                    {formatHeight(answers.heightIn)}, {answers.weightKg} {say("kg")} → {want}
                  </span>
                  {" · "}
                  {verdict === "match" && fill(say("{size} is right."), { size: line.size })}
                  {verdict === "smaller" && fill(say("{size} is too small — this is what comes back. Send {want}."), { size: line.size, want: want ?? "" })}
                  {verdict === "bigger" && fill(say("{size} is one size roomier — fine if the customer wants it loose."), { size: line.size })}
                  {verdict === "unknown" && fill(say("the table has no {size}."), { size: line.size })}
                  {alt && verdict !== "smaller" && ` ${fill(say("Near the limit: with a fuller stomach, {size}."), { size: alt })}`}
                </span>
                {verdict === "smaller" && want && (
                  swap ? (
                    <Button type="button" size="sm" variant="outline" onClick={() => onSwap(line, swap)} data-testid="size-check-swap">
                      {fill(say("Change to {size}"), { size: want })}
                    </Button>
                  ) : (
                    <span className="font-medium">{fill(say("{size} in {color} is not in stock."), { size: want, color: line.color })}</span>
                  )
                )}
              </div>
            );
          })}
      </div>
    </section>
  );
}
