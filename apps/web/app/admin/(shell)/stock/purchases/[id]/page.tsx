"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { PackageCheck, Plus, Printer } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ErrorState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { RecordPage, RecordSection } from "@/components/admin/patterns/record-page";
import { SupplierPaymentModal } from "@/components/admin/payables/payment-modal";
import { PermissionState } from "@/components/admin/permission-state";
import { useCapabilities } from "@/hooks/use-capability";
import { ApiError, getErrorMessage } from "@/lib/api-client";
import * as purchasingApi from "@/lib/api/purchasing";
import * as stockApi from "@/lib/api/stock";
import type { StockPurchase } from "@/lib/api/stock";
import { formatBookDate, formatPrice } from "@/lib/format";
import { cn } from "@/lib/utils";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

const money = (v: number | null | undefined) => (v === null || v === undefined ? "—" : formatPrice(v));
const unitsOf = (p: StockPurchase) => p.lines.reduce((s, l) => s + l.quantity, 0);

/** Paid / part paid / not paid, from the supplier's bill as it stands now. */
function paymentBadge(p: StockPurchase) {
  if (!p.bill) return null;
  if (p.bill.stillToPay <= 0) return <Badge variant="success"><UiText>Paid</UiText></Badge>;
  return p.bill.paid > 0 ? <Badge variant="warning"><UiText>Part paid</UiText></Badge> : <Badge variant="warning"><UiText>Not paid</UiText></Badge>;
}

/**
 * Stock › Purchases › one purchase (human-use track step 1, docs/project/ERP_HUMAN_AUDIT_2026-12-27.md §3): until now a
 * saved purchase was a row that couldn't be opened. This is its page — what came, what it cost, what is paid and what is
 * still owed — with the next things to do: pay the rest, print the voucher, record another. It opens by the purchase's
 * own id or by its goods receipt's id (the Purchases list is a list of receipts), and is where a new purchase lands.
 */
export default function PurchasePage() {
  const say = useUiWords();
  const { id } = useParams<{ id: string }>();
  const saved = useSearchParams().get("saved") === "1";
  const qc = useQueryClient();
  const { can, ready } = useCapabilities();
  const allowed = can("purchasing.view");
  const q = useQuery({ queryKey: stockApi.stockKeys.purchase(id), queryFn: () => stockApi.getStockPurchase(id), enabled: allowed, retry: (n, e) => !(e instanceof ApiError && e.status === 404) && n < 2 });
  const p = q.data?.purchase;
  const owes = Boolean(p?.bill && p.bill.stillToPay > 0);
  const canPay = can("ap.manage") && can("ap.view") && owes && p?.mode === "BOOKED" && Boolean(p?.supplier.id);
  const [paying, setPaying] = useState(false);
  // read fresh each time the dialog opens: it ticks this purchase's bill as it opens, so the bill must be in what it gets
  const account = useQuery({ queryKey: [...purchasingApi.supplierAccountKey(p?.supplier.id ?? ""), "pay"], queryFn: () => purchasingApi.getSupplierAccount(p!.supplier.id!), enabled: paying && canPay, staleTime: 0, gcTime: 0 });
  const back = { href: "/admin/stock/purchases", label: "Purchases" };

  if (ready && !allowed) return <PermissionState icon={PackageCheck} page="Purchases" />;
  if (q.isError) {
    const missing = q.error instanceof ApiError && q.error.status === 404;
    return (
      <div className="space-y-3">
        <ErrorState
          title={missing ? "This purchase isn't here" : "The purchase couldn't load"}
          description={missing ? "It may have come in through a purchase order — those are under Goods receipts." : getErrorMessage(q.error, "Check your connection and try again.")}
          onRetry={missing ? undefined : () => void q.refetch()}
          variant="bordered"
        />
        <Link href={back.href} className={buttonVariants({ size: "sm", variant: "outline" })}><UiText>Back to Purchases</UiText></Link>
      </div>
    );
  }
  if (!p) return <div className="space-y-4" aria-busy="true" aria-label={say("Loading")}><Skeleton className="h-9 w-64" /><Skeleton className="h-24 w-full rounded-xl" /><Skeleton className="h-56 w-full rounded-xl" /></div>;

  const units = unitsOf(p);
  const paidAll = p.bill && p.extras !== null ? p.bill.paid + p.extras : null;
  const laterPaid = p.bill && p.paidNow !== null ? Math.max(0, Math.round((p.bill.paid - p.paidNow - (p.fromAdvance ?? 0)) * 100) / 100) : 0;
  const payer = p.paidFrom ? (p.paidFrom.kind === "OWNER" ? "the owner's own money" : p.paidFrom.name) : null;
  const facts = [p.receipt?.number, formatBookDate(p.date), p.reference].filter(Boolean).join(" · ");

  return (
    <RecordPage
      back={back}
      title={p.supplier.name}
      subtitle={facts}
      status={
        <span className="flex flex-wrap items-center gap-1.5">
          <Badge variant={p.complete ? "success" : "warning"}><UiText>{p.complete ? "In stock" : "Not finished"}</UiText></Badge>
          {p.mode === "BOOKED" && paymentBadge(p)}
          {p.moneyPending && <Badge variant="neutral" title={say("What was paid is kept with the purchase and goes into the books when they start")}><UiText>Not in the books yet</UiText></Badge>}
          {p.duplicateMatches > 0 && <Badge variant="warning"><UiText>Possible duplicate</UiText></Badge>}
        </span>
      }
      actions={
        <>
          {canPay && <Button size="sm" onClick={() => setPaying(true)} loading={paying && account.isFetching} data-testid="purchase-pay">Add payment</Button>}
          <Link href={`/admin/stock/purchases/${p.id}/voucher`} className={cn(buttonVariants({ size: "sm", variant: canPay ? "outline" : "primary" }))} data-testid="purchase-print">
            <Printer className="h-4 w-4" aria-hidden="true" /> <UiText>Print voucher</UiText>
          </Link>
          {can("purchasing.receive") && (
            <Link href="/admin/stock/purchases/new" className={cn(buttonVariants({ size: "sm", variant: "outline" }))} data-testid="purchase-another">
              <Plus className="h-4 w-4" aria-hidden="true" /> <UiText>Record another</UiText>
            </Link>
          )}
        </>
      }
      aside={
        <>
          <RecordSection title="Payment" data-testid="purchase-payment">
            <Card className="divide-y divide-line p-0 text-sm">
              {p.bill === null ? (
                <p className="px-4 py-3 text-fg-muted"><UiText>Your role can&apos;t see what was paid.</UiText></p>
              ) : (
                <>
                  {(p.paidNow ?? 0) > 0 && <Row label={payer ? fill(say("Paid on the day from {name}"), { name: payer }) : "Paid on the day"} value={money(p.paidNow)} />}
                  {(p.fromAdvance ?? 0) > 0 && <Row label="From the advance given earlier" value={money(p.fromAdvance)} />}
                  {laterPaid > 0 && <Row label="Paid later" value={money(laterPaid)} />}
                  {(p.extras ?? 0) > 0 && <Row label="Extra costs, paid on the day" value={money(p.extras)} />}
                  {p.bill.paid <= 0 && (p.extras ?? 0) <= 0 && <p className="px-4 py-3 text-fg-muted"><UiText>Nothing paid yet.</UiText></p>}
                  <Row label="Still to pay" value={money(p.bill.stillToPay)} strong tone={p.bill.stillToPay > 0 ? "warning" : undefined} />
                </>
              )}
            </Card>
            {p.moneyPending && <p className="text-xs text-fg-muted"><UiText>Stock costing hasn&apos;t started on this store, so these figures are kept with the purchase and not in the books.</UiText></p>}
          </RecordSection>
          <RecordSection title="Supplier">
            <Card className="space-y-2 p-4 text-sm">
              <p className="font-medium text-fg">{p.supplier.name}</p>
              {p.supplier.id && can("ap.view")
                ? <Link href={`/admin/finance/payables/${p.supplier.id}`} className="inline-flex min-h-11 items-center font-medium text-fg underline underline-offset-4 sm:min-h-0" data-testid="purchase-supplier-account"><UiText>Supplier account and statement</UiText></Link>
                : <p className="text-fg-muted"><UiText>{p.supplier.id ? "Your role can't see the supplier's account." : "No supplier record — it was recorded with a name only."}</UiText></p>}
            </Card>
          </RecordSection>
          {(p.receipt?.number || p.invoice?.number) && (
            <RecordSection title="Papers">
              <Card className="divide-y divide-line p-0 text-sm">
                {p.receipt?.number && <Row label="Goods receipt" value={<span className="font-mono">{p.receipt.number}</span>} />}
                {p.invoice?.number && <Row label="Supplier bill" value={<span className="font-mono">{p.invoice.number}</span>} />}
              </Card>
            </RecordSection>
          )}
        </>
      }
    >
      {saved && (
        <div data-testid="purchase-saved">
          <Alert variant="success" title="Purchase recorded">
            <UiText>{units.toLocaleString("en-US")} {units === 1 ? "unit is" : "units are"} in stock.</UiText>
            {p.bill && p.mode === "BOOKED" && (p.bill.stillToPay > 0
              ? ` ${fill(say("{amount} is still to pay {name}."), { amount: formatPrice(p.bill.stillToPay), name: p.supplier.name })}`
              : ` ${say("It is paid in full.")}`)}
          </Alert>
        </div>
      )}
      {!p.complete && <Alert variant="warning" title="This purchase isn't finished"><UiText>Part of it was saved. Open Stock — it shows at the top with a Finish button.</UiText></Alert>}

      <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4 max-sm:gap-3" data-testid="purchase-figures">
        <Stat label="Purchase total" value={money(p.total)} />
        <Stat label="Paid" value={money(paidAll)} />
        <Stat label="Still to pay" value={money(p.bill?.stillToPay)} tone={owes ? "warning" : undefined} />
        <Stat label="Units into stock" value={units.toLocaleString("en-US")} />
      </dl>

      <RecordSection title="Items">
        <Card className="divide-y divide-line p-0 text-sm" data-testid="purchase-items">
          {p.lines.map((l) => (
            <div key={l.variantId} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2.5">
              <span className="min-w-0">
                <span className="block text-fg">{l.name}</span>
                <span className="block text-xs text-fg-muted tabular-nums">
                  <UiText>{l.quantity.toLocaleString("en-US")} {l.unit}{l.unitCost !== null ? ` × ${formatPrice(l.unitCost)}` : ""}{l.damaged ? ` · ${l.damaged} arrived damaged` : ""}{l.discount ? ` · ${formatPrice(l.discount)} off` : ""}</UiText>
                </span>
              </span>
              <span className="font-medium tabular-nums text-fg">{money(l.amount)}</span>
            </div>
          ))}
          {p.extrasLines.map((e, i) => (
            <div key={`x${i}`} className="flex items-center justify-between gap-4 px-4 py-2.5">
              <span className="min-w-0 text-fg">{e.description} <span className="text-xs text-fg-muted">· <UiText>extra cost</UiText></span></span>
              <span className="tabular-nums text-fg">{money(e.amount)}</span>
            </div>
          ))}
          <div className="flex items-center justify-between gap-4 px-4 py-3 font-semibold">
            <span className="text-fg"><UiText>Total</UiText></span>
            <span className="tabular-nums text-fg">{money(p.total)}</span>
          </div>
        </Card>
        {p.lines.some((l) => l.unitCost !== null) && p.extrasLines.length > 0 && <p className="text-xs text-fg-muted"><UiText>Each item&apos;s cost per unit includes its share of the extra costs.</UiText></p>}
      </RecordSection>

      {p.note && (
        <RecordSection title="Note">
          <p className="whitespace-pre-wrap text-sm text-fg">{p.note}</p>
        </RecordSection>
      )}

      {paying && account.isError && (
        <Alert variant="danger" loadFailed title="The supplier's account couldn't be loaded" action={<Button size="sm" variant="outline" onClick={() => void account.refetch()}>Retry</Button>}>{getErrorMessage(account.error, "")}</Alert>
      )}
      {paying && account.data && !account.isFetching && (
        <SupplierPaymentModal
          account={account.data}
          billId={p.invoice?.id}
          onClose={() => setPaying(false)}
          onDone={() => {
            setPaying(false);
            void qc.invalidateQueries({ queryKey: stockApi.stockKeys.all });
            void qc.invalidateQueries({ queryKey: purchasingApi.payablesKeys.all });
            void qc.invalidateQueries({ queryKey: ["finance"] });
          }}
        />
      )}
    </RecordPage>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "warning" }) {
  return (
    <Card className="p-4">
      <dt className="text-sm text-fg-muted"><UiText>{label}</UiText></dt>
      <dd className={cn("text-lg font-semibold tabular-nums", tone === "warning" ? "text-warning-fg" : "text-fg")}>{value}</dd>
    </Card>
  );
}

function Row({ label, value, strong, tone }: { label: string; value: React.ReactNode; strong?: boolean; tone?: "warning" }) {
  return (
    <div className={cn("flex items-center justify-between gap-4 px-4 py-2.5", strong && "font-semibold")}>
      <span className="min-w-0 text-fg"><UiText>{label}</UiText></span>
      <span className={cn("shrink-0 tabular-nums", tone === "warning" ? "text-warning-fg" : "text-fg")}>{value}</span>
    </div>
  );
}
