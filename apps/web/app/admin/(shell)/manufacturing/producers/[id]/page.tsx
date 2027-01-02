"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Scissors } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { RecordPage, RecordSection } from "@/components/admin/patterns/record-page";
import { PermissionState } from "@/components/admin/permission-state";
import { MO_STATUS_BADGE, MO_STATUS_LABEL } from "@/components/admin/manufacturing/status";
import { useCapabilities } from "@/hooks/use-capability";
import { getErrorMessage } from "@/lib/api-client";
import * as mfg from "@/lib/api/manufacturing";
import { formatPrice, upperFirst } from "@/lib/format";
import { DISPLAY_LOCALE } from "@clothing-brand/shared";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

const num = (n: number) => n.toLocaleString(DISPLAY_LOCALE);

/** ERP OS W5 P3: one tailor's or factory's account. Paying happens in their payables account, linked here. */
export default function ProducerAccountPage() {
  const say = useUiWords();
  const { id } = useParams<{ id: string }>();
  const { can, ready } = useCapabilities();
  const allowed = can("manufacturing.view");
  const q = useQuery({ queryKey: mfg.producerKeys.account(id), queryFn: () => mfg.getProducerAccount(id), enabled: allowed });

  if (ready && !allowed) return <PermissionState icon={Scissors} page="Tailors & factories" />;
  const back = { href: "/admin/manufacturing/producers", label: "Tailors & factories" };
  if (q.isLoading || !ready) return <RecordPage back={back} title="Loading…"><Skeleton className="h-64 w-full" /></RecordPage>;
  if (q.isError || !q.data) {
    return (
      <RecordPage back={back} title="Tailor or factory">
        <Alert variant="danger" loadFailed title="Couldn't load this account" action={<Button size="sm" variant="outline" onClick={() => q.refetch()}>Retry</Button>}>{getErrorMessage(q.error, "")}</Alert>
      </RecordPage>
    );
  }
  const a = q.data;
  return (
    <RecordPage
      back={back}
      title={a.producer.displayName}
      subtitle={[a.producer.phone, a.producer.code].filter(Boolean).join(" · ")}
      actions={can("ap.view") && <Link href={`/admin/finance/payables/${a.producer.id}`} className={buttonVariants({ size: "sm", variant: "outline" })} data-testid="producer-pay"><UiText>Bills & payments</UiText></Link>}
    >
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Open runs" value={num(a.totals.openRuns)} />
        <Stat label="Pieces still due" value={num(a.totals.piecesDue)} />
        <Stat label="Delivered" value={num(a.totals.delivered)} hint={a.totals.delivered ? `${num(a.totals.accepted)} accepted · ${num(a.totals.rejected)} rejected` : undefined} />
        {a.work && <Stat label="Work not billed yet" value={formatPrice(a.work.notBilled)} hint={a.work.awaitingApproval ? `${formatPrice(a.work.awaitingApproval)} waiting for approval` : `${formatPrice(a.work.approved)} approved in all`} />}
      </dl>

      <RecordSection title="Your materials with them" description="Issued to them and not yet used, returned or written off.">
        {a.materialsWithThem.length === 0 ? (
          <Card className="px-4 py-5 text-sm text-fg-muted"><UiText>Nothing of yours is with them now.</UiText></Card>
        ) : (
          <Card className="overflow-hidden p-0">
            <ul>
              {a.materialsWithThem.map((m) => (
                <li key={m.variantId} className="flex items-center justify-between gap-3 border-t border-line-subtle px-4 py-3 first:border-t-0">
                  <span className="min-w-0 text-fg">{m.name}</span>
                  <span className="shrink-0 font-semibold tabular-nums text-fg">{num(m.quantity)} {m.unit}</span>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </RecordSection>

      <RecordSection title="Runs">
        {a.runs.length === 0 ? (
          <Card className="px-4 py-5 text-sm text-fg-muted"><UiText>No runs yet.</UiText></Card>
        ) : (
          <Card className="overflow-hidden p-0">
            <ul>
              {a.runs.map((r) => (
                <li key={r.id} className="border-t border-line-subtle first:border-t-0">
                  <Link href={`/admin/manufacturing/production-orders/${r.id}`} className="flex items-start gap-3 px-4 py-3 transition-colors hover:bg-surface-hover" data-testid="producer-run">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-fg">{r.product.name}</span>
                      <span className="block text-sm text-fg-muted tabular-nums"><UiText>{r.number} · {num(r.delivered)} of {num(r.planned)} delivered{r.rejected ? ` · ${num(r.rejected)} rejected` : ""}</UiText>{r.expectedDate ? ` · ${fill(say("due {date}"), { date: r.expectedDate })}` : ""}</span>
                    </span>
                    <Badge variant={MO_STATUS_BADGE[r.status]} className="shrink-0">{upperFirst(say(MO_STATUS_LABEL[r.status]))}</Badge>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </RecordSection>
    </RecordPage>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="ui-card p-4">
      <dt className="text-sm text-fg-muted"><UiText>{label}</UiText></dt>
      <dd className="mt-1 text-xl font-semibold tabular-nums text-fg">{value}</dd>
      {hint && <dd className="mt-0.5 text-xs text-fg-muted"><UiText>{hint}</UiText></dd>}
    </div>
  );
}
