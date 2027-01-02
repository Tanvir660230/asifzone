"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { MessageSquareText, Package, Plus, ShoppingBag, X, type LucideIcon } from "lucide-react";
import type { ConversationDetail } from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { EmptyState, ErrorState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import { SearchInput } from "@/components/ui/search-input";
import { Skeleton } from "@/components/ui/skeleton";
import { useCapability } from "@/hooks/use-capability";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useMediaQuery } from "@/hooks/use-media-query";
import { orderReply, productReply, stockLine } from "@/lib/admin/reply-text";
import { listReadyAnswers } from "@/lib/api/inbox";
import { lookupCaller } from "@/lib/api/phone-calls";
import { listProducts } from "@/lib/api/products";
import { formatPrice, formatStoreDate, orderStatusShortLabel } from "@/lib/format";
import { productDisplayPrice } from "@/lib/pricing-display";
import { UiText } from "@/components/ui/ui-text";

export type HelperTab = "answers" | "products" | "orders";
const TABS: Record<HelperTab, { label: string; button?: string; icon: LucideIcon }> = {
  answers: { label: "Saved answers", button: "Answers", icon: MessageSquareText },
  products: { label: "Products", icon: Package },
  orders: { label: "Orders", icon: ShoppingBag },
};
/** Wide enough for the list, the chat and this side by side; otherwise it slides over the chat. */
export const BESIDE = "(min-width: 1280px)";

/** The three buttons over the reply box. */
export function HelperButtons({ open, onOpen }: { open: HelperTab | null; onOpen: (tab: HelperTab | null) => void }) {
  const canOrders = useCapability("orders.view");
  return (
    <div className="-ml-2 flex flex-wrap" role="group" aria-label="Add to the reply">
      {(Object.keys(TABS) as HelperTab[]).filter((t) => t !== "orders" || canOrders).map((t) => {
        const { label, button = label, icon: Icon } = TABS[t];
        return (
          <Button key={t} type="button" variant="ghost" size="sm" aria-pressed={open === t} className="aria-pressed:bg-accent/[0.08]" onClick={() => onOpen(open === t ? null : t)} data-testid={`helper-${t}`}>
            <Icon size={14} aria-hidden="true" /> {button}
          </Button>
        );
      })}
    </div>
  );
}

/**
 * Saved answers, products and this customer's orders beside the chat (docs/INBOX_HELPER.md). One tap puts the words in the
 * reply box; a person still reads and sends them.
 */
export function ReplyHelper({ tab, thread, onUse, onClose }: { tab: HelperTab; thread: ConversationDetail; onUse: (text: string) => void; onClose: () => void }) {
  const beside = useMediaQuery(BESIDE);
  const content = tab === "answers" ? <Answers thread={thread} onUse={onUse} /> : tab === "products" ? <Products onUse={onUse} /> : <Orders thread={thread} onUse={onUse} />;
  if (!beside) {
    return (
      <Drawer open onClose={onClose} title={TABS[tab].label} widthClassName="max-w-md">
        <div className="p-4" data-testid="reply-helper">{content}</div>
      </Drawer>
    );
  }
  return (
    <aside aria-label={TABS[tab].label} className="flex w-72 shrink-0 flex-col border-l border-line-subtle" data-testid="reply-helper">
      <div className="flex items-center justify-between gap-2 border-b border-line-subtle py-2 pl-4 pr-2">
        <h3 className="ui-subheading">{TABS[tab].label}</h3>
        <IconButton size="sm" aria-label={`Close ${TABS[tab].label}`} onClick={onClose}>
          <X size={16} aria-hidden="true" />
        </IconButton>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">{content}</div>
    </aside>
  );
}

const Loading = () => (
  <div className="space-y-2" aria-busy="true" aria-label="Loading">
    {[0, 1, 2].map((i) => <Skeleton key={i} className="h-16 w-full rounded-xl" />)}
  </div>
);

/** One thing to put in the reply: what it says, and the button. */
function Item({ name, children, use }: { name: string; children: ReactNode; use: () => void }) {
  return (
    <li className="py-3 first:pt-0" data-testid="helper-item">
      {children}
      <Button type="button" variant="outline" size="sm" className="mt-2" onClick={use} aria-label={`Add ${name} to the reply`}>
        <Plus size={14} aria-hidden="true" /> Add to reply
      </Button>
    </li>
  );
}

function Answers({ thread, onUse }: { thread: ConversationDetail; onUse: (text: string) => void }) {
  const [search, setSearch] = useState("");
  const { data, isLoading, refetch } = useQuery({ queryKey: ["inbox", "answers", thread.id], queryFn: () => listReadyAnswers(thread.id), staleTime: 60_000 });
  if (isLoading) return <Loading />;
  if (!data) return <ErrorState title="The saved answers couldn't be loaded" onRetry={() => refetch()} />;
  const library = <Link href="/admin/saved-answers" className="font-medium text-accent hover:underline"><UiText>Saved answers</UiText></Link>;
  if (!data.answers.length) return <EmptyState icon={MessageSquareText} title="No saved answers yet" description={<>Write or approve one on the {library} page.</>} className="py-8" />;
  const words = search.trim().toLowerCase();
  const shown = data.answers.filter((a) => `${a.title} ${a.text}`.toLowerCase().includes(words));
  return (
    <div className="space-y-3">
      {data.answers.length > 5 && <SearchInput value={search} onChange={setSearch} placeholder="Search answers" aria-label="Search saved answers" />}
      {shown.length === 0 && <p className="text-sm text-fg-muted"><UiText>Nothing matches.</UiText></p>}
      <ul className="divide-y divide-line-subtle">
        {shown.map((a) => (
          <Item key={a.id} name={a.title} use={() => onUse(a.text)}>
            <p className="text-sm font-medium text-fg">{a.title}</p>
            <p className="mt-0.5 line-clamp-4 whitespace-pre-wrap break-words text-sm text-fg-muted">{a.text}</p>
          </Item>
        ))}
      </ul>
    </div>
  );
}

function Products({ onUse }: { onUse: (text: string) => void }) {
  const [search, setSearch] = useState("");
  const words = useDebouncedValue(search, 300).trim();
  // Only what the store shows: a link to anything else would not open for the customer.
  const { data, isLoading, refetch } = useQuery({
    queryKey: ["inbox", "products", words],
    queryFn: ({ signal }) => listProducts({ search: words || undefined, status: "PUBLISHED", pageSize: 12 }, { signal }),
    placeholderData: (prev) => prev,
    staleTime: 30_000,
  });
  return (
    <div className="space-y-3">
      <SearchInput value={search} onChange={setSearch} placeholder="Product name or SKU" aria-label="Search products" />
      {isLoading ? (
        <Loading />
      ) : !data ? (
        <ErrorState title="The products couldn't be loaded" onRetry={() => refetch()} />
      ) : data.items.length === 0 ? (
        <p className="text-sm text-fg-muted">{words ? "No product on the store matches." : "No products on the store yet."}</p>
      ) : (
        <ul className="divide-y divide-line-subtle">
          {data.items.map((p) => (
            <Item key={p.id} name={p.name} use={() => onUse(productReply(p, window.location.origin))}>
              <p className="flex items-baseline justify-between gap-2 text-sm">
                <span className="min-w-0 font-medium text-fg">{p.name}</span>
                <span className="shrink-0 tabular-nums text-fg">{formatPrice(productDisplayPrice(p).price)}</span>
              </p>
              <p className="mt-0.5 text-sm tabular-nums text-fg-muted">{stockLine(p)}</p>
            </Item>
          ))}
        </ul>
      )}
    </div>
  );
}

function Orders({ thread, onUse }: { thread: ConversationDetail; onUse: (text: string) => void }) {
  const phone = thread.phone;
  const { data, isLoading, refetch } = useQuery({ queryKey: ["caller-card", phone], queryFn: () => lookupCaller(phone!), enabled: !!phone, staleTime: 60_000 });
  if (!phone) return <EmptyState icon={ShoppingBag} title="No phone number yet" description="Ask for the number the order was made with, then search it in Orders." className="py-8" />;
  if (isLoading) return <Loading />;
  if (!data) return <ErrorState title="The orders couldn't be loaded" onRetry={() => refetch()} />;
  const orders = [...data.openOrders, ...data.recentOrders];
  if (!orders.length) return <EmptyState icon={ShoppingBag} title="No orders on this number" className="py-8" />;
  return (
    <ul className="divide-y divide-line-subtle">
      {orders.map((o) => (
        <Item key={o.id} name={o.orderNumber} use={() => onUse(orderReply(o))}>
          <p className="flex items-baseline justify-between gap-2 text-sm">
            <Link href={`/admin/orders/${o.id}`} className="min-w-0 truncate font-medium text-fg hover:underline">{o.orderNumber}</Link>
            <span className="shrink-0 tabular-nums text-fg">{formatPrice(o.total)}</span>
          </p>
          <p className="mt-0.5 text-sm text-fg-muted">
            {orderStatusShortLabel(o.status)}
            {o.courierStatus && ` · courier: ${o.courierStatus.replace(/_/g, " ")}`} · {formatStoreDate(o.createdAt)}
          </p>
          <p className="mt-0.5 line-clamp-2 text-sm text-fg-muted">{o.items.join(", ")}</p>
        </Item>
      ))}
    </ul>
  );
}
