"use client";

import Link from "next/link";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Product } from "@clothing-brand/shared";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { useCapabilities } from "@/hooks/use-capability";
import { getErrorMessage } from "@/lib/api-client";
import * as stockApi from "@/lib/api/stock";

/** Saved with the change in the stock history, which asks why for every new selling rule. */
const REASON = { on: "Always in stock switched on in the product form", off: "Always in stock switched off in the product form" };

/** Sets the product's selling rule to "keep selling" or "stop at zero" — the same rule, endpoint and history as the Stock
 * page's Selling rule. Stock itself is never changed. */
export const setAlwaysInStock = (productId: string, on: boolean) =>
  stockApi.setStockPolicy(productId, { policy: on ? "UNLIMITED" : "TRACKED", reason: on ? REASON.on : REASON.off });

interface AlwaysInStockFieldProps {
  /** Missing while the product is being created: the choice is kept in `draft` and applied once the draft exists. */
  initial?: Product;
  draft: boolean;
  onDraftChange: (on: boolean) => void;
  tracked: boolean;
}

/** "Always in stock" on the product form, so a product can be put on sale before its stock is entered. */
export function AlwaysInStockField({ initial, draft, onDraftChange, tracked }: AlwaysInStockFieldProps) {
  const { can } = useCapabilities();
  const qc = useQueryClient();
  const save = useMutation({
    meta: { reportedByCaller: true },
    mutationFn: (on: boolean) => setAlwaysInStock(initial!.id, on),
    onSuccess: async (_, on) => {
      toast.success(on ? "Always in stock is on" : "Always in stock is off. It now stops selling at zero");
      void qc.invalidateQueries({ queryKey: stockApi.stockKeys.all });
      await qc.invalidateQueries({ queryKey: ["product", initial!.id] });
    },
    onError: (e) => toast.error(getErrorMessage(e, "That couldn't be changed")),
  });

  if (!can("inventory.adjust")) return null;
  // Attar filled to order has its own three rules, per size: those stay on the Stock page.
  if (initial?.fillToOrder) {
    return (
      <p className="text-sm text-fg-muted">
        This product is filled to order. Set how far it sells on the <Link href="/admin/stock" className="font-medium text-accent hover:underline">Stock page</Link>.
      </p>
    );
  }

  const saved = initial ? initial.stockPolicy === "UNLIMITED" : draft;
  const checked = !tracked || (save.isPending ? save.variables : saved);
  const someStopAtZero = initial?.variants.some((v) => v.stockPolicy === "TRACKED") ?? false;
  const detail = !tracked
    ? "Stock isn't tracked for this product, so it never sells out."
    : checked
      ? someStopAtZero
        ? "It keeps selling at zero stock, except the sizes set to “Sell what’s left”."
        : "It keeps selling at zero stock. What sells before you enter stock is counted as owed."
      : initial?.stockPolicy === "BACKORDER"
        ? "It sells a set number of extra pieces per size, then shows sold out. Turning this on removes that limit."
        : "It shows sold out when stock reaches zero.";

  return (
    <div className="flex items-start justify-between gap-4" data-testid="always-in-stock">
      <div className="min-w-0">
        <p className="text-sm font-medium text-fg">Always in stock</p>
        <p className="mt-0.5 text-sm text-fg-muted">{detail}</p>
      </div>
      <Switch
        aria-label="Always in stock"
        checked={checked}
        disabled={!tracked || save.isPending}
        onChange={(on) => (initial ? save.mutate(on) : onDraftChange(on))}
      />
    </div>
  );
}
