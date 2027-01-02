"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery } from "@tanstack/react-query";
import { CalendarClock, ChevronRight, ClipboardList, Layers, ListChecks, Plus } from "lucide-react";
import { COUNT_SESSION_KIND_LABELS, CYCLE_DAILY_MAX, type CountSessionSummary, type CreateCountSessionInput } from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { EmptyState, ErrorState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { ListPage } from "@/components/admin/patterns/list-page";
import { getErrorMessage } from "@/lib/api-client";
import { getStockOverview } from "@/lib/api/stock";
import * as countApi from "@/lib/api/stock-count";
import { formatStoreDateTime, timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";
import { UiText } from "@/components/ui/ui-text";

/** Stock › Stock count: counts in progress (continue on any phone), a new one (full, today's cycle, or chosen items), and the
 * last finished ones. */
export function CountHome() {
  const q = useQuery({ queryKey: countApi.countKeys.list, queryFn: countApi.listCountSessions, refetchInterval: 30_000 });
  const [creating, setCreating] = useState(false);

  return (
    <ListPage
      title="Stock count"
      description="Count the shelf on your phone — tap + or −, type, or scan. It saves as you go; finish when you're done."
      action={
        <Button onClick={() => setCreating(true)} data-testid="new-count">
          <Plus size={16} aria-hidden="true" /> New count
        </Button>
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
          <section aria-labelledby="count-drafts">
            <h2 id="count-drafts" className="ui-subheading mb-2.5">
              <UiText>In progress</UiText>
            </h2>
            {q.data.drafts.length === 0 ? (
              <EmptyState icon={ClipboardList} title="No count in progress" description="Start one — a full count, today's cycle count, or just a few items." action={<Button onClick={() => setCreating(true)}>New count</Button>} />
            ) : (
              <ul className="space-y-2">
                {q.data.drafts.map((d) => (
                  <SessionRow key={d.id} s={d} />
                ))}
              </ul>
            )}
          </section>
          {q.data.recent.length > 0 && (
            <section aria-labelledby="count-recent">
              <h2 id="count-recent" className="ui-subheading mb-2.5">
                <UiText>Finished</UiText>
              </h2>
              <ul className="space-y-2">
                {q.data.recent.map((d) => (
                  <SessionRow key={d.id} s={d} />
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
      {creating && <NewCountSheet onClose={() => setCreating(false)} />}
    </ListPage>
  );
}

function SessionRow({ s }: { s: CountSessionSummary }) {
  const pct = s.lines ? Math.round((s.countedLines / s.lines) * 100) : 0;
  return (
    <li>
      <Link href={`/admin/stock/count/${s.id}`} className="ui-card flex items-center gap-3 px-4 py-3 transition-colors hover:border-line-strong">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-fg">{s.name}</p>
          <p className="truncate text-xs text-fg-muted">
            {COUNT_SESSION_KIND_LABELS[s.kind]} ·{" "}
            {s.status === "DRAFT" ? `${s.countedLines} of ${s.lines} counted · ${timeAgo(s.updatedAt)}` : s.status === "FINAL" ? `final ${s.finalizedAt ? formatStoreDateTime(s.finalizedAt) : ""}${s.finalizedBy ? ` by ${s.finalizedBy}` : ""}` : "cancelled"}
          </p>
          {s.status === "DRAFT" && (
            <div className="mt-2 h-1 overflow-hidden rounded-full bg-accent/[0.07]">
              <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
            </div>
          )}
        </div>
        <ChevronRight size={18} className="shrink-0 text-fg-subtle" aria-hidden="true" />
      </Link>
    </li>
  );
}

type Kind = CreateCountSessionInput["kind"];

function NewCountSheet({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [kind, setKind] = useState<Kind>("CYCLE");
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const suggestions = useQuery({ queryKey: countApi.countKeys.suggestions, queryFn: countApi.countSuggestions, staleTime: 60_000 });
  const overview = useQuery({ queryKey: ["stock-overview-for-count"], queryFn: getStockOverview, staleTime: 60_000 });
  const products = useMemo(() => {
    const map = new Map<string, { id: string; name: string; sizes: number }>();
    for (const i of overview.data?.groups.flatMap((g) => g.items) ?? []) {
      const p = map.get(i.productId) ?? { id: i.productId, name: i.productName, sizes: 0 };
      p.sizes += 1;
      map.set(i.productId, p);
    }
    const words = search.trim().toLowerCase();
    return [...map.values()].filter((p) => !words || p.name.toLowerCase().includes(words)).sort((a, b) => a.name.localeCompare(b.name));
  }, [overview.data, search]);
  const allItems = overview.data?.groups.reduce((n, g) => n + g.items.length, 0);
  const due = suggestions.data?.items ?? [];
  const dueByClass = { A: due.filter((d) => d.cycleClass === "A").length, B: due.filter((d) => d.cycleClass === "B").length, C: due.filter((d) => d.cycleClass === "C").length };

  const create = useMutation({
    mutationFn: () => countApi.createCountSession({ kind, name: name.trim() || undefined, ...(kind === "CUSTOM" ? { productIds: [...picked] } : {}) }),
    onSuccess: (r) => router.push(`/admin/stock/count/${r.id}`),
    onError: (err) => toast.error(getErrorMessage(err, "Couldn't start the count")),
  });

  const choices: Array<{ value: Kind; icon: typeof Layers; title: string; text: string }> = [
    { value: "CYCLE", icon: CalendarClock, title: "Today's cycle count", text: suggestions.data ? (due.length ? `${Math.min(due.length, CYCLE_DAILY_MAX)} items today${due.length > CYCLE_DAILY_MAX ? ` of ${due.length} due` : ""} — A ${dueByClass.A} · B ${dueByClass.B} · C ${dueByClass.C}` : "Nothing is due today") : "Working out what's due…" },
    { value: "CUSTOM", icon: ListChecks, title: "Choose items", text: "A shelf, a category or a few products" },
    { value: "FULL", icon: Layers, title: "Full count", text: allItems !== undefined ? `Every item — ${allItems}` : "Every stock item" },
  ];
  const disabled = (kind === "CUSTOM" && picked.size === 0) || (kind === "CYCLE" && due.length === 0);

  return (
    <Modal
      open
      onClose={onClose}
      title="New count"
      widthClassName="max-w-lg"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={create.isPending} disabled={disabled} onClick={() => create.mutate()}>
            Start counting
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <div role="radiogroup" aria-label="What to count" className="space-y-2">
          {choices.map((c) => (
            <button
              key={c.value}
              type="button"
              role="radio"
              aria-checked={kind === c.value}
              onClick={() => setKind(c.value)}
              className={cn(
                "flex w-full items-center gap-3 rounded-2xl border px-3.5 py-3 text-left transition-colors",
                kind === c.value ? "border-accent bg-accent/[0.03]" : "border-line-subtle hover:border-line-strong",
              )}
            >
              <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", kind === c.value ? "bg-accent text-accent-fg" : "bg-accent/[0.05] text-fg-muted")}>
                <c.icon size={18} aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-fg"><UiText>{c.title}</UiText></span>
                <span className="block truncate text-xs text-fg-muted"><UiText>{c.text}</UiText></span>
              </span>
            </button>
          ))}
        </div>

        {kind === "CUSTOM" && (
          <div className="space-y-2">
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find products" aria-label="Find products" />
            <div className="ui-inset max-h-[38vh] overflow-y-auto">
              {overview.isLoading ? (
                <Skeleton className="m-3 h-20 rounded-lg" />
              ) : products.length === 0 ? (
                <p className="px-3 py-6 text-center text-sm text-fg-muted max-sm:py-5"><UiText>No products match.</UiText></p>
              ) : (
                <ul className="divide-y divide-line-subtle">
                  {products.map((p) => (
                    <li key={p.id}>
                      <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-accent/[0.03]">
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
            <p className="text-xs text-fg-muted">{picked.size} chosen · every size of a chosen product is counted.</p>
          </div>
        )}

        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name (optional) — e.g. Caps shelf" aria-label="Name" maxLength={80} />
      </div>
    </Modal>
  );
}
