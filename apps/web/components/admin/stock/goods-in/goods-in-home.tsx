"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ChevronRight, PackageOpen, Plus } from "lucide-react";
import type { GoodsInSummary } from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { EmptyState, ErrorState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { ListPage } from "@/components/admin/patterns/list-page";
import { useCapabilities } from "@/hooks/use-capability";
import { getErrorMessage } from "@/lib/api-client";
import { getStockOverview } from "@/lib/api/stock";
import * as goodsInApi from "@/lib/api/goods-in";
import { formatStoreDateTime, timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";
import { UiText } from "@/components/ui/ui-text";

/**
 * Stock › Goods in: a supplier's delivery counted in on the phone, the same way as a stock count. Deliveries being counted
 * (any phone continues them), a new one, and the last ones done.
 */
export function GoodsInHome() {
  const { can } = useCapabilities();
  const q = useQuery({ queryKey: goodsInApi.goodsInKeys.list, queryFn: goodsInApi.listGoodsIn, refetchInterval: 30_000 });
  const [starting, setStarting] = useState(useSearchParams().get("start") === "1"); // from Record purchase's "Count the delivery instead"
  const canStart = can("purchasing.receive");

  return (
    <ListPage
      title="Goods in"
      description="Count what the supplier sent, size by size. Fix any number until you press Done — then it goes into stock and the stickers are ready."
      action={
        canStart ? (
          <Button onClick={() => setStarting(true)} data-testid="goods-in-start">
            <Plus size={16} aria-hidden="true" /> Count delivery
          </Button>
        ) : undefined
      }
    >
      {q.isError ? (
        <ErrorState onRetry={() => void q.refetch()} />
      ) : !q.data ? (
        <div className="space-y-2">
          <Skeleton className="h-20 w-full rounded-2xl" />
          <Skeleton className="h-20 w-full rounded-2xl" />
        </div>
      ) : (
        <div className="space-y-8 max-sm:space-y-4">
          <section aria-labelledby="goods-in-open">
            <h2 id="goods-in-open" className="ui-subheading mb-2.5">
              <UiText>Being counted</UiText>
            </h2>
            {q.data.drafts.length === 0 ? (
              <EmptyState
                icon={PackageOpen}
                title="Nothing being counted"
                description="When a delivery arrives, start here and count it on your phone."
                action={canStart ? <Button onClick={() => setStarting(true)}>Count delivery</Button> : undefined}
              />
            ) : (
              <ul className="space-y-2">
                {q.data.drafts.map((d) => (
                  <Row key={d.id} s={d} />
                ))}
              </ul>
            )}
          </section>
          {q.data.recent.length > 0 && (
            <section aria-labelledby="goods-in-done">
              <h2 id="goods-in-done" className="ui-subheading mb-2.5">
                <UiText>Done</UiText>
              </h2>
              <ul className="space-y-2">
                {q.data.recent.map((d) => (
                  <Row key={d.id} s={d} />
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
      {starting && canStart && <StartSheet suppliers={q.data?.suppliers ?? []} onClose={() => setStarting(false)} />}
    </ListPage>
  );
}

function Row({ s }: { s: GoodsInSummary }) {
  const asked = s.ordered > 0 ? ` of ${s.ordered} asked` : "";
  const status =
    s.status === "DRAFT"
      ? `${s.pieces} pcs counted${asked} · ${timeAgo(s.updatedAt)}`
      : s.status === "FINAL"
        ? `${s.pieces} pcs in${asked} · ${s.finalizedAt ? formatStoreDateTime(s.finalizedAt) : ""}`
        : "cancelled";
  return (
    <li>
      <Link href={`/admin/stock/goods-in/${s.id}`} className="ui-card flex min-h-[64px] items-center gap-3 px-4 py-3 transition-colors hover:border-line-strong">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-fg">{s.name}</p>
          <p className="truncate text-xs text-fg-muted">
            {status}
            {s.createdBy ? ` · ${s.createdBy}` : ""}
          </p>
        </div>
        {s.status === "DRAFT" && <span className="shrink-0 rounded-full bg-info-soft px-2 py-0.5 text-xs font-medium text-info-fg"><UiText>Open</UiText></span>}
        <ChevronRight size={18} className="shrink-0 text-fg-subtle" aria-hidden="true" />
      </Link>
    </li>
  );
}

/** Who sent it, their memo number, and (optional) the products that came — their sizes are ready to count. */
function StartSheet({ suppliers, onClose }: { suppliers: string[]; onClose: () => void }) {
  const router = useRouter();
  const [supplier, setSupplier] = useState(suppliers[0] ?? "");
  const [reference, setReference] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  useEffect(() => {
    if (!supplier && suppliers[0]) setSupplier(suppliers[0]);
  }, [suppliers, supplier]);
  const overview = useQuery({ queryKey: ["stock-overview-for-goods-in"], queryFn: getStockOverview, staleTime: 60_000 });
  const products = useMemo(() => {
    const map = new Map<string, { id: string; name: string; sizes: number }>();
    for (const i of overview.data?.groups.flatMap((g) => g.items) ?? []) {
      const p = map.get(i.productId) ?? { id: i.productId, name: i.productName, sizes: 0 };
      p.sizes += 1;
      map.set(i.productId, p);
    }
    const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return [...map.values()].filter((p) => words.every((w) => p.name.toLowerCase().includes(w))).sort((a, b) => a.name.localeCompare(b.name));
  }, [overview.data, search]);

  const start = useMutation({
    mutationFn: () => goodsInApi.startGoodsIn({ supplierName: supplier.trim(), reference: reference.trim() || null, productIds: [...picked] }),
    onSuccess: (r) => router.push(`/admin/stock/goods-in/${r.id}`),
    onError: (err) => toast.error(getErrorMessage(err, "Couldn't start")),
  });
  const ok = supplier.trim().length >= 2;

  return (
    <Modal
      open
      onClose={onClose}
      title="Count delivery"
      description="Count them next — scan stickers or tap + per size."
      widthClassName="max-w-lg"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={start.isPending} disabled={!ok} onClick={() => start.mutate()} data-testid="goods-in-start-counting">
            Start counting
          </Button>
        </div>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (ok) start.mutate();
        }}
      >
        <p className="text-sm text-fg-muted">
          <UiText>Have the bill with its prices?</UiText> <Link href="/admin/stock/purchases/new" className="font-medium text-accent underline-offset-4 hover:underline" data-testid="goods-in-bill-instead"><UiText>Record it from the bill instead</UiText></Link>
        </p>
        <div className="space-y-2">
          <label htmlFor="goods-in-supplier" className="text-sm font-medium text-fg">
            <UiText>From</UiText>
          </label>
          <Input id="goods-in-supplier" value={supplier} onChange={(e) => setSupplier(e.target.value)} placeholder="Supplier, e.g. YG Fashion" maxLength={120} autoComplete="off" />
          {suppliers.length > 0 && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Suppliers used before">
              {suppliers.map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={supplier === s}
                  onClick={() => setSupplier(s)}
                  className={cn("h-8 rounded-full px-3 text-sm font-medium transition-colors", supplier === s ? "bg-fg text-surface" : "bg-accent/[0.05] text-fg-muted hover:text-fg")}
                >
                  {s}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="space-y-2">
          <label htmlFor="goods-in-ref" className="text-sm font-medium text-fg">
            <UiText>Memo number</UiText> <span className="font-normal text-fg-muted"><UiText>(optional)</UiText></span>
          </label>
          <Input id="goods-in-ref" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="From the supplier's memo" maxLength={100} autoComplete="off" />
        </div>
        <div className="space-y-2">
          <p className="text-sm font-medium text-fg">
            <UiText>What came</UiText> <span className="font-normal text-fg-muted"><UiText>(optional — or scan as you count)</UiText></span>
          </p>
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find products" aria-label="Find products" />
          <div className="ui-inset max-h-[32vh] overflow-y-auto">
            {overview.isError ? (
              <p className="px-3 py-6 text-center text-sm text-fg-muted max-sm:py-5"><UiText>Couldn&apos;t load the products — you can still start and scan.</UiText></p>
            ) : overview.isLoading ? (
              <Skeleton className="m-3 h-20 rounded-lg" />
            ) : products.length === 0 ? (
              <p className="px-3 py-6 text-center text-sm text-fg-muted max-sm:py-5"><UiText>No products match.</UiText></p>
            ) : (
              <ul className="divide-y divide-line-subtle">
                {products.map((p) => (
                  <li key={p.id}>
                    <label className="flex min-h-[44px] cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-accent/[0.03]">
                      <Checkbox
                        checked={picked.has(p.id)}
                        onChange={(e) =>
                          setPicked((s) => {
                            const next = new Set(s);
                            if (e.target.checked) next.add(p.id);
                            else next.delete(p.id);
                            return next;
                          })
                        }
                      />
                      <span className="min-w-0 flex-1 truncate text-sm text-fg">{p.name}</span>
                      <span className="shrink-0 text-xs text-fg-muted">{p.sizes > 1 ? `${p.sizes} sizes` : ""}</span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {picked.size > 0 && <p className="text-xs text-fg-muted">{picked.size} chosen · every size is ready to count.</p>}
        </div>
      </form>
    </Modal>
  );
}
