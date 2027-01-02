"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Factory } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { RecordPage, RecordSection } from "@/components/admin/patterns/record-page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { HScrollShadow } from "@/components/ui/h-scroll-shadow";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableCell, TableHead, TableHeaderCell, TableRow } from "@/components/ui/table";
import { toast } from "@/components/ui/toast";
import { ReasonModal } from "@/components/admin/purchasing/reason-modal";
import { IssueModal, ReturnModal, UsageModal } from "@/components/admin/manufacturing/custody-modals";
import { ProductionCosts } from "@/components/admin/manufacturing/production-costs";
import { ProductionDeliveries } from "@/components/admin/manufacturing/production-deliveries";
import { ProductionClose } from "@/components/admin/manufacturing/production-close";
import { ProductionStages } from "@/components/admin/manufacturing/production-stages";
import { RunDemands } from "@/components/admin/manufacturing/made-to-order";
import { ProductPackaging, ProductionStepper } from "@/components/admin/manufacturing/production-stepper";
import { useCurrentAdmin } from "@/hooks/use-current-admin";
import { SizeColorGrid } from "@/components/admin/manufacturing/size-color-grid";
import { formatUnitCost } from "@/components/admin/manufacturing/format";
import { COST_GROUP_LABEL, MO_STATUS_BADGE, MO_STATUS_LABEL } from "@/components/admin/manufacturing/status";
import { useCapabilities } from "@/hooks/use-capability";
import { getErrorMessage } from "@/lib/api-client";
import * as mfg from "@/lib/api/manufacturing";
import { formatBookDate, formatPrice, upperFirst, countLabel } from "@/lib/format";
import { PermissionState } from "@/components/admin/permission-state";
import { DISPLAY_LOCALE } from "@clothing-brand/shared";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

/** One production order (docs/MANUFACTURING.md §5): the plan by size and colour, the materials it needs against what is in
 * stock, the planned costs, and the actions its state allows. */
export default function ProductionOrderPage() {
  const say = useUiWords();
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { can, ready } = useCapabilities();
  const me = useCurrentAdmin();
  const allowed = can("manufacturing.view");
  const mo = useQuery({ queryKey: mfg.manufacturingKeys.order(id), queryFn: () => mfg.getProductionOrder(id), enabled: allowed });
  const [cancelling, setCancelling] = useState(false);
  const [custody, setCustody] = useState<"issue" | "return" | "usage" | null>(null);
  const moves = useQuery({ queryKey: mfg.manufacturingKeys.moves(id), queryFn: () => mfg.listMaterialMoves(id), enabled: allowed });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: mfg.manufacturingKeys.all });
  const act = useMutation({
    mutationFn: ({ action, reason }: { action: "approve" | "reopen" | "cancel"; reason?: string }) => mfg.productionOrderAction(id, action, reason),
    onSuccess: (o) => { refresh(); setCancelling(false); toast.success(fill(say("{number} is {status}"), { number: o.number, status: say(MO_STATUS_LABEL[o.status]) })); },
    onError: (err) => toast.error(getErrorMessage(err, "That didn't work")),
  });
  const remove = useMutation({
    mutationFn: () => mfg.deleteProductionOrder(id),
    onSuccess: () => { refresh(); toast.success("Draft deleted"); router.push("/admin/manufacturing/production-orders"); },
    onError: (err) => toast.error(getErrorMessage(err, "The draft couldn't be deleted")),
  });

  if (ready && !allowed) return <PermissionState icon={Factory} page="Manufacturing" />;
  if (mo.isLoading) return <Skeleton className="h-64 w-full" />;
  if (mo.isError || !mo.data) return <Alert variant="danger" loadFailed title="This production order couldn't be loaded" action={<Button size="sm" variant="outline" onClick={() => mo.refetch()}>Retry</Button>}>{getErrorMessage(mo.error, "")}</Alert>;
  const o = mo.data;
  const product = { id: o.product.id, name: o.product.name, variants: o.lines.map((l) => ({ id: l.variantId, sku: l.sku, size: l.size, color: l.color, stock: 0 })) };
  const quantities = Object.fromEntries(o.lines.map((l) => [l.variantId, l.plannedQty]));
  const shortfalls = o.materials.filter((m) => m.shortfall > 0);
  const open = ["APPROVED", "IN_PRODUCTION", "PARTIALLY_RECEIVED", "RECEIVED"].includes(o.status);
  const inProduction = ["IN_PRODUCTION", "PARTIALLY_RECEIVED", "RECEIVED"].includes(o.status);
  const issuedAny = o.materials.some((m) => m.issuedQty > 0);

  return (
    <RecordPage
      back={{ href: "/admin/manufacturing/production-orders", label: "Production orders" }}
      title={o.number}
      subtitle={<>{o.product.name} · {o.inHouse || !o.producer ? say("made in-house") : <><UiText>by</UiText> <Link href={`/admin/manufacturing/producers/${o.producer.id}`} className="font-medium text-fg underline-offset-4 hover:underline" data-testid="mo-producer-link">{o.producer.displayName}</Link></>} · {fill(say("ordered {date}"), { date: formatBookDate(o.orderDate) })}{o.expectedDate ? ` · ${fill(say("expected {date}"), { date: formatBookDate(o.expectedDate) })}` : ""}</>}
      status={<Badge variant={MO_STATUS_BADGE[o.status]} data-testid="mo-status">{upperFirst(say(MO_STATUS_LABEL[o.status]))}</Badge>}
      actions={
        <>
          {can("manufacturing.approve") && o.status === "DRAFT" && <Button size="sm" loading={act.isPending} onClick={() => act.mutate({ action: "approve" })} data-testid="mo-approve">Approve plan</Button>}
          {can("manufacturing.approve") && o.status === "APPROVED" && <Button size="sm" variant="outline" onClick={() => act.mutate({ action: "reopen" })}>Back to draft</Button>}
          {can("manufacturing.manage") && (o.status === "DRAFT" || o.status === "APPROVED") && <Button size="sm" variant="outline" onClick={() => setCancelling(true)}>Cancel order</Button>}
          {can("manufacturing.move_stock") && open && o.materials.some((m) => m.suppliedBy === "BUSINESS") && <Button size="sm" onClick={() => setCustody("issue")} data-testid="mo-issue">Issue materials</Button>}
          {can("manufacturing.move_stock") && open && o.materials.some((m) => m.atProducer > 0) && <Button size="sm" variant="outline" onClick={() => setCustody("return")} data-testid="mo-return">Return unused</Button>}
          {can("manufacturing.manage") && inProduction && issuedAny && <Button size="sm" variant="outline" onClick={() => setCustody("usage")} data-testid="mo-usage">Record usage</Button>}
          {can("manufacturing.manage") && o.status === "DRAFT" && <Button size="sm" variant="ghost" loading={remove.isPending} onClick={() => remove.mutate()}>Delete draft</Button>}
        </>
      }
    >
      <ProductionStepper status={o.status} />
      {o.cancelledReason && <p className="text-sm text-fg-muted"><UiText>Cancelled: {o.cancelledReason}</UiText></p>}

      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Stat label="Units planned" value={o.plannedUnits.toLocaleString(DISPLAY_LOCALE)} />
        <Stat label="Bill of materials" value={o.bom ? say(`Version ${o.bom.version}`) : say("By hand")} />
        {o.planned && <Stat label="Planned cost" value={plannedValue(say, o.planned.totalCost, o.planned.materialsWithoutCost)} hint={o.planned.materialsWithoutCost ? `Excludes ${countLabel(o.planned.materialsWithoutCost, "material")} with no known cost yet` : undefined} />}
        {o.planned && <Stat label="Planned cost per unit" value={o.planned.costPerUnit === null ? "—" : plannedValue(say, o.planned.costPerUnit, o.planned.materialsWithoutCost)} />}
        {o.wip && o.status !== "CLOSED" && (issuedAny || o.wip.costs > 0) && <Stat label="In work in progress" value={formatPrice(o.wip.total)} hint={`Materials ${formatPrice(o.wip.materials)} · costs ${formatPrice(o.wip.costs)}${o.wip.transferred ? ` · to stock −${formatPrice(o.wip.transferred)}` : ""}`} />}
        {o.finalCost && o.status === "CLOSED" && <Stat label="Final cost per unit" value={o.finalCost.perAcceptedUnit === null ? "—" : formatPrice(o.finalCost.perAcceptedUnit)} hint={`${o.progress.accepted.toLocaleString(DISPLAY_LOCALE)} accepted · total ${formatPrice(o.finalCost.goods)}`} />}
      </dl>
      {o.terms && <Card className="p-4 text-sm"><p className="text-fg-muted"><UiText>Agreed rate & terms</UiText></p><p className="whitespace-pre-line text-fg">{o.terms}</p></Card>}

      {o.status !== "CANCELLED" && o.status !== "CLOSED" && <ProductionStages orderId={o.id} can={(c) => can(c as never)} />}
      <RunDemands runId={o.id} canManage={can("manufacturing.manage")} />

      <RecordSection title="Sizes and colours">
        <SizeColorGrid product={product} quantities={quantities} readOnly />
      </RecordSection>

      <RecordSection title="Materials">
        {shortfalls.length > 0 && o.status !== "CANCELLED" && (
          <Alert variant="warning" title={shortfalls.length === 1 ? "Short of 1 material" : `Short of ${shortfalls.length} materials`}>
            {/* stock UI redesign: name each one and how much, with the way to buy it */}
            <ul className="mt-1 space-y-0.5" data-testid="mo-shortfalls">
              {shortfalls.map((m) => (
                <li key={m.id}><span className="font-medium">{m.name}</span>: {fill(say("need {needed}, {have} in stock — {short} short"), { needed: `${m.plannedQty.toLocaleString(DISPLAY_LOCALE)} ${m.stockUnit}`, have: m.inStock.toLocaleString(DISPLAY_LOCALE), short: `${m.shortfall.toLocaleString(DISPLAY_LOCALE)} ${m.stockUnit}` })}</li>
              ))}
            </ul>
            <Link href="/admin/stock/purchases/new" className="mt-2 inline-block text-sm font-medium underline underline-offset-4"><UiText>Buy what&apos;s missing</UiText></Link>
          </Alert>
        )}
        {o.materials.length ? (
          <Card className="overflow-hidden p-0">
            <HScrollShadow>
              <Table>
                <TableHead>
                  <tr>
                    <TableHeaderCell>Material</TableHeaderCell>
                    <TableHeaderCell align="right">Needed</TableHeaderCell>
                    <TableHeaderCell align="right">In stock</TableHeaderCell>
                    <TableHeaderCell align="right">Short</TableHeaderCell>
                    {issuedAny && <TableHeaderCell align="right">Issued</TableHeaderCell>}
                    {issuedAny && <TableHeaderCell align="right">Used · scrap · back</TableHeaderCell>}
                    {issuedAny && <TableHeaderCell align="right">With producer</TableHeaderCell>}
                    {o.planned && <TableHeaderCell align="right">Planned cost</TableHeaderCell>}
                  </tr>
                </TableHead>
                <tbody>
                  {o.materials.map((m) => (
                    <TableRow key={m.id} data-testid="mo-material">
                      <TableCell className="min-w-56">
                        <span className="font-mono text-xs text-fg-muted">{m.sku}</span>
                        <span className="block text-sm">{m.name}</span>
                        <span className="block text-xs text-fg-muted"><UiText>{m.suppliedBy === "PRODUCER" ? "Supplied by the producer" : m.fromBom ? `From BOM${m.qtyPerUnit ? ` · ${fill(say("{amount} per unit"), { amount: `${Number(m.qtyPerUnit)} ${m.stockUnit}` })}${Number(m.wastagePct) ? ` + ${Number(m.wastagePct)}%` : ""}` : ""}` : "Added by hand"}</UiText></span>
                      </TableCell>
                      <TableCell align="right" className="whitespace-nowrap tabular-nums">{m.plannedQty.toLocaleString(DISPLAY_LOCALE)} {m.stockUnit}</TableCell>
                      <TableCell align="right" className="whitespace-nowrap tabular-nums">{m.suppliedBy === "PRODUCER" ? "—" : `${m.inStock.toLocaleString(DISPLAY_LOCALE)} ${m.stockUnit}`}</TableCell>
                      <TableCell align="right" className={m.shortfall ? "whitespace-nowrap tabular-nums text-danger-fg" : "tabular-nums text-fg-muted"}>{m.shortfall ? `${m.shortfall.toLocaleString(DISPLAY_LOCALE)} ${m.stockUnit}` : "—"}</TableCell>
                      {issuedAny && <TableCell align="right" className="whitespace-nowrap tabular-nums">{m.suppliedBy === "PRODUCER" ? "—" : <>{m.issuedQty.toLocaleString(DISPLAY_LOCALE)} {m.stockUnit}{m.issuedValue !== null && m.issuedQty > 0 ? <span className="block text-xs text-fg-muted">{formatPrice(m.issuedValue)}</span> : null}</>}</TableCell>}
                      {issuedAny && <TableCell align="right" className="whitespace-nowrap tabular-nums text-sm">{m.suppliedBy === "PRODUCER" ? "—" : `${m.consumedQty.toLocaleString(DISPLAY_LOCALE)} · ${m.scrappedQty.toLocaleString(DISPLAY_LOCALE)} · ${m.returnedQty.toLocaleString(DISPLAY_LOCALE)}`}</TableCell>}
                      {issuedAny && <TableCell align="right" className={m.atProducer > 0 ? "whitespace-nowrap font-medium tabular-nums" : "tabular-nums text-fg-muted"}>{m.suppliedBy === "PRODUCER" ? "—" : `${m.atProducer.toLocaleString(DISPLAY_LOCALE)} ${m.stockUnit}`}</TableCell>}
                      {o.planned && <TableCell align="right" className="whitespace-nowrap tabular-nums">{m.plannedCost === null ? say(m.suppliedBy === "PRODUCER" ? "in producer price" : o.status === "DRAFT" ? "at approval" : "no cost known") : <>{formatPrice(m.plannedCost)}<span className="block text-xs text-fg-muted">{formatUnitCost(m.plannedUnitCost!, m.stockUnit)}</span></>}</TableCell>}
                    </TableRow>
                  ))}
                </tbody>
              </Table>
            </HScrollShadow>
          </Card>
        ) : (
          <p className="text-sm text-fg-muted"><UiText>No materials planned — choose a bill of materials or add materials by hand.</UiText></p>
        )}
      </RecordSection>

      {can("finance.view") && o.status !== "CANCELLED" && <ProductPackaging productId={o.product.id} />}

      {/* Once approved, the plan appears in Production costs' planned-vs-actual table. */}
      {o.planned && o.status === "DRAFT" && (
        <RecordSection title="Planned costs">
          <Card className="divide-y divide-line p-0 text-sm">
            <div className="flex justify-between gap-3 px-4 py-2.5"><span><UiText>Materials (from stock, at average cost)</UiText></span><span className="tabular-nums">{plannedValue(say, o.planned.materialCost, o.planned.materialsWithoutCost)}</span></div>
            {o.plannedCosts.map((c) => (
              <div key={c.id} className="flex justify-between gap-3 px-4 py-2.5">
                <span>{c.category.name} <span className="text-xs text-fg-muted">· {say(COST_GROUP_LABEL[c.category.group])}{c.basis ? ` · ${c.basis}` : ""}</span></span>
                <span className="tabular-nums">{c.amount === null ? "—" : formatPrice(c.amount)}</span>
              </div>
            ))}
            <div className="flex justify-between gap-3 px-4 py-2.5 font-semibold"><span><UiText>Total</UiText></span><span className="tabular-nums">{plannedValue(say, o.planned.totalCost, o.planned.materialsWithoutCost)}</span></div>
          </Card>
        </RecordSection>
      )}

      {o.status !== "DRAFT" && o.status !== "CANCELLED" && <ProductionDeliveries order={o} can={(c) => can(c)} onChanged={refresh} />}

      {o.status !== "DRAFT" && o.status !== "CANCELLED" && <ProductionCosts order={o} can={(c) => can(c)} adminId={me.data?.admin.id ?? null} onChanged={refresh} />}

      <ProductionClose order={o} canClose={can("manufacturing.approve")} onChanged={refresh} />

      {moves.data && moves.data.moves.length > 0 && (
        <RecordSection title="Material movements">
          <Card className="divide-y divide-line p-0 text-sm" data-testid="mo-moves">
            {moves.data.moves.map((mv) => (
              <div key={mv.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                <span className="min-w-0"><span className={mv.kind === "ISSUE" ? "font-medium text-fg" : "font-medium text-fg"}><UiText>{mv.kind === "ISSUE" ? "Issued" : "Returned"}</UiText></span> <span className="font-mono text-xs text-fg-muted">{mv.sku}</span> {mv.quantity.toLocaleString(DISPLAY_LOCALE)} {mv.stockUnit}{mv.note ? <span className="text-fg-muted"> · {mv.note}</span> : null}{mv.overIssueReason ? <span className="text-xs text-warning-fg"> · {say("over plan")}: {mv.overIssueReason}</span> : null}</span>
                <span className="whitespace-nowrap tabular-nums text-fg-muted">{o.wip ? `${formatPrice(mv.value)} · ` : ""}{new Date(mv.createdAt).toLocaleString(DISPLAY_LOCALE)}</span>
              </div>
            ))}
          </Card>
        </RecordSection>
      )}

      {custody === "issue" && <IssueModal order={o} canApprove={can("manufacturing.approve")} onClose={() => setCustody(null)} onDone={() => { refresh(); setCustody(null); }} />}
      {custody === "return" && <ReturnModal order={o} onClose={() => setCustody(null)} onDone={() => { refresh(); setCustody(null); }} />}
      {custody === "usage" && <UsageModal order={o} onClose={() => setCustody(null)} onDone={() => { refresh(); setCustody(null); }} />}
      {cancelling && <ReasonModal title={fill(say("Cancel {number}"), { number: o.number })} hint="Nothing was issued, so the order can be cancelled." loading={act.isPending} onClose={() => setCancelling(false)} onConfirm={(reason) => act.mutate({ action: "cancel", reason })} />}
    </RecordPage>
  );
}

/** A planned figure that is missing some material costs is never shown as a plain (understated) number. */
function plannedValue(say: (phrase: string) => string, value: number, missing: number): string {
  if (!missing) return formatPrice(value);
  return value === 0 ? say("Not known yet") : `${formatPrice(value)}+`;
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card className="p-4">
      <dt className="text-sm text-fg-muted"><UiText>{label}</UiText></dt>
      <dd className="text-lg font-semibold tabular-nums text-fg">{value}</dd>
      {hint && <dd className="text-xs text-fg-muted"><UiText>{hint}</UiText></dd>}
    </Card>
  );
}
