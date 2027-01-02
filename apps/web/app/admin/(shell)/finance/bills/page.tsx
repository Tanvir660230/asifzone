"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ChevronRight, FileText } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { SegmentedControl } from "@/components/ui/tabs";
import { toast } from "@/components/ui/toast";
import { ListPage } from "@/components/admin/patterns/list-page";
import { PermissionState } from "@/components/admin/permission-state";
import { OwedToYouView } from "@/components/admin/finance/owed-to-you";
import { QuickAdd } from "@/components/admin/finance/quick-add";
import { SupplierPaymentModal } from "@/components/admin/payables/payment-modal";
import { useCapabilities } from "@/hooks/use-capability";
import { getErrorMessage } from "@/lib/api-client";
import * as financeApi from "@/lib/api/finance";
import * as booksApi from "@/lib/api/finance-books";
import * as purchasingApi from "@/lib/api/purchasing";
import type { SupplierAccount } from "@/lib/api/purchasing";
import { summariseBills } from "@/lib/finance/bills-summary";
import { formatPrice as formatExact } from "@/lib/format";
import { cn } from "@/lib/utils";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

/** Whole taka, like Money's Overview — the pages behind each row show the paisa. */
const formatPrice = (v: number) => formatExact(Math.round(v));
const shortDate = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** One thing to pay. `late` paints it red; `pay` puts a Pay button on the row, `href` opens the page that pays it. */
/** `overdue` is the part of `amount` already late (a supplier balance is partly due later); it defaults to all of it when
 * `late`, none otherwise. */
type Bill = { key: string; title: string; detail: string; amount: number; late?: boolean; overdue?: number; pay?: () => void; href?: string; testId?: string };

type View = "out" | "in";

/** Both directions of the same question: what you owe, and (`?view=in`) what is owed to you. */
export default function BillsPage() {
  const say = useUiWords();
  const view: View = useSearchParams().get("view") === "in" ? "in" : "out";
  const router = useRouter();
  const { can, ready } = useCapabilities();
  const sides = (
    <SegmentedControl<View>
      aria-label={say("Which way the money goes")}
      size="md"
      value={view}
      onChange={(v) => router.replace(v === "in" ? "/admin/finance/bills?view=in" : "/admin/finance/bills", { scroll: false })}
      options={[{ value: "out", label: "You owe" }, { value: "in", label: "Owed to you" }]}
    />
  );
  if (ready && !can("finance.view")) return <PermissionState icon={FileText} page="Bills to pay" />;
  if (view === "out") return <YouOwe sides={sides} />;
  return (
    <ListPage title="Owed to you" description="Who still has to pay you, and for how long." descriptionOnPhone filters={sides} className="space-y-7">
      <OwedToYouView enabled={ready} />
    </ListPage>
  );
}

/**
 * Bills to pay (docs/FINANCE_SIMPLE.md): everything the business owes, on one page, the way an owner thinks of it —
 * suppliers, staff, loans, renewals and partners — each with the date it is due and one tap to pay. Every figure comes
 * from the page that owns it (supplier dues, payroll, loans, prepaid renewals, partner shares); paying a supplier or a
 * partner opens the same form those pages use, so the approval rules and the books are exactly the same.
 */
function YouOwe({ sides }: { sides: ReactNode }) {
  const say = useUiWords();
  const { can, ready } = useCapabilities();
  const qc = useQueryClient();
  const books = can("finance.view");
  const sensitive = can("finance.sensitive");
  const suppliersOn = books && can("ap.view");
  const canPaySuppliers = can("ap.manage");

  const ageing = useQuery({ queryKey: purchasingApi.payablesKeys.ageing(), queryFn: purchasingApi.payablesAgeing, enabled: ready && suppliersOn });
  const payroll = useQuery({ queryKey: financeApi.payrollKeys.overview(), queryFn: financeApi.getPayroll, enabled: ready && sensitive });
  const loans = useQuery({ queryKey: financeApi.loanKeys.all(), queryFn: financeApi.listLoans, enabled: ready && books });
  const renewals = useQuery({ queryKey: booksApi.centerKeys.renewals(), queryFn: booksApi.listRenewals, enabled: ready && books });
  const home = useQuery({ queryKey: booksApi.ownerHomeKey(), queryFn: () => booksApi.getOwnerHome(), enabled: ready && books });

  const [paying, setPaying] = useState<SupplierAccount | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [partnerId, setPartnerId] = useState<string | null>(null);

  async function paySupplier(id: string) {
    setOpening(id);
    try {
      setPaying(await qc.fetchQuery({ queryKey: purchasingApi.supplierAccountKey(id), queryFn: () => purchasingApi.getSupplierAccount(id), staleTime: 0 }));
    } catch (e) {
      toast.error(getErrorMessage(e, "That supplier's bills couldn't be opened"));
    } finally {
      setOpening(null);
    }
  }

  const supplierBills: Bill[] = (ageing.data?.suppliers ?? [])
    .filter((s) => s.balance >= 1)
    .sort((a, b) => b.overdue - a.overdue || b.balance - a.balance)
    .map((s) => ({
      key: s.supplier.id,
      title: s.supplier.displayName,
      detail: s.overdue >= 1 ? `${formatPrice(s.overdue)} overdue` : `${s.invoices} bill${s.invoices === 1 ? "" : "s"} · not due yet`,
      amount: s.balance,
      late: s.overdue >= 1,
      overdue: s.overdue,
      ...(canPaySuppliers ? { pay: () => void paySupplier(s.supplier.id) } : { href: `/admin/finance/payables/${s.supplier.id}` }),
      testId: "bill-supplier",
    }));

  const staffBills: Bill[] = [];
  if (payroll.data) {
    const p = payroll.data;
    if (p.unpaidNet >= 1) staffBills.push({ key: "unpaid", title: say("Salaries not paid yet"), detail: "From pay runs already done", amount: p.unpaidNet, late: true, href: "/admin/finance/payroll" });
    const withheld = p.withheld.reduce((s, w) => s + w.owed, 0);
    if (withheld >= 1) staffBills.push({ key: "withheld", title: say("Tax and fund held from salaries"), detail: p.withheld.map((w) => w.account.name).join(", "), amount: withheld, href: "/admin/finance/payroll" });
  }

  const loanBills: Bill[] = (loans.data?.loans ?? [])
    .filter((l) => l.status === "ACTIVE" && (l.overdue.amount >= 1 || l.nextInstalment))
    .map((l) => ({
      key: l.id,
      title: fill(say("{lender} loan"), { lender: l.lender }),
      detail: l.overdue.amount >= 1
        ? `${l.overdue.instalments} instalment${l.overdue.instalments === 1 ? "" : "s"} overdue`
        : `Next instalment ${shortDate(l.nextInstalment!.dueDate)} · ${formatPrice(l.outstanding)} still owed`,
      amount: l.overdue.amount >= 1 ? l.overdue.amount : l.nextInstalment!.payment,
      late: l.overdue.amount >= 1,
      href: "/admin/finance/loans",
    }));

  const renewalBills: Bill[] = (renewals.data?.renewals ?? [])
    .filter((r) => r.status === "RENEW_SOON" || r.status === "EXPIRED")
    .sort((a, b) => a.daysToEnd - b.daysToEnd)
    .map((r) => ({
      key: r.id,
      title: r.name,
      detail: r.status === "EXPIRED" ? `Ran out ${shortDate(r.serviceEnd)}` : `Renew by ${shortDate(r.serviceEnd)} · ${r.daysToEnd} day${r.daysToEnd === 1 ? "" : "s"} left`,
      amount: r.renewalAmount ?? r.amount,
      late: r.status === "EXPIRED",
      href: "/admin/finance/prepaid",
    }));

  const partnerBills: Bill[] = (home.data?.people?.partners ?? [])
    .filter((p) => p.available >= 1)
    .map((p) => ({ key: p.id, title: p.name, detail: "Profit share earned and not paid", amount: p.available, pay: () => setPartnerId(p.id), testId: "bill-partner" }));

  const sections: Array<{ id: string; title: string; hint: string; href: string; bills: Bill[]; q: { isLoading: boolean; isError: boolean; error: unknown; refetch: () => unknown }; on: boolean }> = [
    { id: "suppliers", title: "Suppliers", hint: "Goods and materials bought on credit", href: "/admin/finance/payables", bills: supplierBills, q: ageing, on: suppliersOn },
    { id: "staff", title: "Staff pay", hint: "Salaries and what is held from them", href: "/admin/finance/payroll", bills: staffBills, q: payroll, on: sensitive },
    { id: "loans", title: "Loans", hint: "Instalments due", href: "/admin/finance/loans", bills: loanBills, q: loans, on: books },
    { id: "renewals", title: "Renewals", hint: "Hosting, domain and other costs paid ahead", href: "/admin/finance/prepaid", bills: renewalBills, q: renewals, on: books },
    { id: "partners", title: "Partners", hint: "Profit shares you can pay now", href: "/admin/finance/equity", bills: partnerBills, q: home, on: sensitive },
  ].filter((s) => s.on);

  const shown = sections.filter((s) => !s.q.isError);
  const loading = !ready || sections.some((s) => s.q.isLoading);
  const all = shown.flatMap((s) => s.bills);
  const { total, late } = summariseBills(all);
  const nothing = !loading && all.length === 0 && sections.every((s) => !s.q.isError);

  return (
    <ListPage title="Bills to pay" description="Everything you owe and when, with one tap to pay." descriptionOnPhone filters={sides} className="space-y-7">
      {loading ? (
        <BillsSkeleton />
      ) : (
        <>
          {total >= 1 && (
            <section className="liquid-pass p-5 sm:p-6" aria-label={say("What you owe")} data-testid="bills-total">
              <p className="text-base font-medium text-fg-muted"><UiText>You owe</UiText></p>
              <p className="mt-1 text-figure-md font-semibold leading-none tracking-[-0.03em] tabular-nums text-fg">{formatPrice(total)}</p>
              <p className={cn("mt-2 text-base", late >= 1 ? "text-danger-fg" : "text-fg-muted")}>
                {late >= 1 ? <><span className="font-medium tabular-nums">{formatPrice(late)}</span> <UiText>of it is overdue — pay that first</UiText></> : <UiText>Nothing is overdue</UiText>}
              </p>
            </section>
          )}

          {nothing && (
            <p className="liquid flex items-start gap-3 px-5 py-4 text-sm text-fg-muted" data-testid="bills-empty">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success-fg" aria-hidden="true" />
              <span><span className="block font-medium text-fg"><UiText>Nothing to pay right now</UiText></span><UiText>Supplier bills, salaries, loan instalments, renewals and partner shares appear here when they are due.</UiText></span>
            </p>
          )}

          {sections.map((s) =>
            s.q.isError ? (
              <Alert key={s.id} variant="danger" loadFailed title={fill(say("Couldn't load {name}"), { name: say(s.title).toLowerCase() })} action={<Button size="sm" variant="outline" onClick={() => s.q.refetch()}>Retry</Button>}>
                {getErrorMessage(s.q.error, "Try again in a moment.")}
              </Alert>
            ) : s.bills.length > 0 ? (
              <Section key={s.id} id={s.id} title={s.title} hint={s.hint} href={s.href} total={s.bills.reduce((t, b) => t + b.amount, 0)}>
                {s.bills.map((b) => <BillRow key={b.key} bill={b} busy={opening === b.key} />)}
              </Section>
            ) : null,
          )}
        </>
      )}

      {paying && (
        <SupplierPaymentModal
          account={paying}
          onClose={() => setPaying(null)}
          onDone={() => {
            setPaying(null);
            void qc.invalidateQueries({ queryKey: purchasingApi.payablesKeys.all });
            void qc.invalidateQueries({ queryKey: ["finance"] });
          }}
        />
      )}
      {partnerId && home.data && <QuickAdd home={home.data} initial="PAY_PARTNER" partnerId={partnerId} onClose={() => setPartnerId(null)} />}
    </ListPage>
  );
}

function Section({ id, title, hint, href, total, children }: { id: string; title: string; hint: string; href: string; total: number; children: ReactNode }) {
  return (
    <section aria-labelledby={`bills-${id}`} data-testid={`bills-${id}`}>
      <div className="mb-3 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 id={`bills-${id}`} className="text-lg font-semibold tracking-tight text-fg">
            <Link href={href} className="hover:text-accent"><UiText>{title}</UiText></Link>
          </h2>
          <p className="text-sm text-fg-muted"><UiText>{hint}</UiText></p>
        </div>
        {total >= 1 && <p className="shrink-0 text-lg font-semibold tabular-nums text-fg">{formatPrice(total)}</p>}
      </div>
      <ul className="liquid divide-y divide-line-subtle overflow-hidden">{children}</ul>
    </section>
  );
}

function BillRow({ bill, busy }: { bill: Bill; busy: boolean }) {
  const say = useUiWords();
  const body = (
    <>
      <span className={cn("h-2.5 w-2.5 shrink-0 rounded-full", bill.late ? "bg-danger-solid" : "bg-warning-solid")} aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium text-fg">{bill.title}</span>
        <span className={cn("block text-xs", bill.late ? "text-danger-fg" : "text-fg-muted")}><UiText>{bill.detail}</UiText></span>
      </span>
      {bill.amount >= 1 && <span className="shrink-0 tabular-nums text-fg">{formatPrice(bill.amount)}</span>}
    </>
  );
  if (bill.pay) {
    return (
      <li className="flex min-h-14 items-center gap-3 px-5 py-3 text-sm" data-testid={bill.testId}>
        {body}
        <Button size="sm" className="shrink-0 rounded-full" onClick={bill.pay} loading={busy} aria-label={fill(say("Pay {name}"), { name: bill.title })}>Pay</Button>
      </li>
    );
  }
  return (
    <li data-testid={bill.testId}>
      <Link href={bill.href ?? "#"} className="flex min-h-14 items-center gap-3 px-5 py-3 text-sm hover:bg-white/60">
        {body}
        <ChevronRight className="h-4 w-4 shrink-0 text-fg-muted" aria-hidden="true" />
      </Link>
    </li>
  );
}

function BillsSkeleton() {
  const say = useUiWords();
  return (
    <div className="space-y-7" aria-busy="true" aria-label={say("Loading your bills")}>
      <Skeleton className="h-36 w-full rounded-3xl" />
      <Skeleton className="h-40 w-full rounded-2xl" />
      <Skeleton className="h-28 w-full rounded-2xl" />
    </div>
  );
}
