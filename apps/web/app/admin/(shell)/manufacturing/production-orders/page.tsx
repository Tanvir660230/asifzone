"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Factory, Plus, Trash2 } from "lucide-react";
import { ErrorPanelMark } from "@/components/ui/error-panel-mark";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { HScrollShadow } from "@/components/ui/h-scroll-shadow";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { SearchInput } from "@/components/ui/search-input";
import { Select } from "@/components/ui/select";
import { Table, TableCell, TableHead, TableHeaderCell, TableMessageRow, TableRow, TableSkeleton } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import { EmptyState } from "@/components/admin/empty-state";
import { ModuleTabs } from "@/components/admin/module-tabs";
import { ListPage } from "@/components/admin/patterns/list-page";
import { ProductPicker } from "@/components/admin/manufacturing/product-picker";
import { SizeColorGrid } from "@/components/admin/manufacturing/size-color-grid";
import { MO_STATUS_BADGE, MO_STATUS_LABEL } from "@/components/admin/manufacturing/status";
import { useCapabilities } from "@/hooks/use-capability";
import { getErrorMessage } from "@/lib/api-client";
import * as mfg from "@/lib/api/manufacturing";
import type { ProducibleProduct, ProductionOrderStatus } from "@/lib/api/manufacturing";
import * as purchasingApi from "@/lib/api/purchasing";
import { formatPrice, upperFirst, formatBookDate } from "@/lib/format";
import { PermissionState } from "@/components/admin/permission-state";
import { DISPLAY_LOCALE } from "@clothing-brand/shared";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { fill } from "@/lib/ui-words";

/** Production orders (docs/MANUFACTURING.md §5): what is being made, by whom, in which sizes and colours, from which
 * materials, at what planned cost. */
export default function ProductionOrdersPage() {
  const say = useUiWords();
  const { can, ready } = useCapabilities();
  const allowed = can("manufacturing.view");
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const searchParams = useSearchParams();
  // Production home's "New production run" opens the form straight away (?new=1).
  const [creating, setCreating] = useState(() => searchParams.get("new") === "1");
  const query = { status: status || undefined, q: q.trim() || undefined, pageSize: 100 };
  const list = useQuery({ queryKey: mfg.manufacturingKeys.orders(query), queryFn: () => mfg.listProductionOrders(query), enabled: allowed });
  const setup = useQuery({ queryKey: mfg.manufacturingKeys.status(), queryFn: mfg.manufacturingStatus, enabled: allowed });

  if (ready && !allowed) {
    return (
      <div>
        <ModuleTabs />
        <PermissionState icon={Factory} page="Manufacturing" />
      </div>
    );
  }
  const showCost = can("costing.view");
  return (
    <ListPage
      title="Production runs"
      description="Products you commission from a factory or make in-house — planned by size and colour, with the materials and costs they need."
      action={can("manufacturing.manage") && <Button size="sm" onClick={() => setCreating(true)} data-testid="new-mo"><Plus className="h-4 w-4" /> New production run</Button>}
      className="space-y-6 max-sm:space-y-4"
    >
      {setup.data && mfg.needsManufacturingSetup(setup.data) && <SetupNotice canSetUp={can("finance.configure")} />}
      <div className="flex flex-wrap gap-3">
        <SearchInput value={q} onChange={setQ} placeholder="Number, product or producer" wrapperClassName="w-full sm:w-72" />
        <Select aria-label={say("Status")} value={status} onChange={(e) => setStatus(e.target.value)} className="w-full sm:w-48">
          <option value=""><UiText>Every status</UiText></option>
          {(Object.keys(MO_STATUS_LABEL) as ProductionOrderStatus[]).map((s) => <option key={s} value={s}>{upperFirst(say(MO_STATUS_LABEL[s]))}</option>)}
        </Select>
      </div>
      {/* Phone: one card per run (the owner works on the phone); the table is for wider screens. */}
      <ul className="space-y-2 sm:hidden" aria-label={say("Production runs")}>
        {list.isLoading && <li><Card className="h-20 animate-pulse" /></li>}
        {list.isError && <li><Alert variant="danger" loadFailed title="Production runs couldn't be loaded" action={<Button size="sm" variant="outline" onClick={() => list.refetch()}>Retry</Button>}>{getErrorMessage(list.error, "")}</Alert></li>}
        {list.data?.productionOrders.map((o) => (
          <li key={o.id}>
            <Link href={`/admin/manufacturing/production-orders/${o.id}`} className="ui-card block p-4 transition-colors hover:bg-surface-hover active:bg-surface-hover" data-testid="mo-card">
              <span className="flex items-start justify-between gap-3">
                <span className="min-w-0">
                  <span className="block truncate text-base font-medium text-fg">{o.product.name}</span>
                  <span className="block text-sm text-fg-muted">{o.number} · {o.inHouse ? say("In-house") : o.producer?.displayName}</span>
                </span>
                <Badge variant={MO_STATUS_BADGE[o.status]} className="shrink-0">{upperFirst(say(MO_STATUS_LABEL[o.status]))}</Badge>
              </span>
              <span className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-fg-muted tabular-nums">
                <span><UiText>{o.plannedUnits.toLocaleString(DISPLAY_LOCALE)} pcs</UiText></span>
                {o.expectedDate && <span>{fill(say("Due {date}"), { date: formatBookDate(o.expectedDate) })}</span>}
                {showCost && o.planned && <span>{formatPrice(o.planned.totalCost)}</span>}
              </span>
            </Link>
          </li>
        ))}
        {list.data?.productionOrders.length === 0 && <li><EmptyState icon={Factory} title="No production runs" description={status || q ? "Nothing matches these filters." : "Plan your first production run."} /></li>}
      </ul>
      <Card className="overflow-hidden p-0 max-sm:hidden">
        <HScrollShadow>
          <Table>
            <TableHead>
              <tr>
                <TableHeaderCell>Order</TableHeaderCell>
                <TableHeaderCell>Product</TableHeaderCell>
                <TableHeaderCell>Producer</TableHeaderCell>
                <TableHeaderCell align="right">Units</TableHeaderCell>
                <TableHeaderCell>Expected</TableHeaderCell>
                {showCost && <TableHeaderCell align="right">Planned cost</TableHeaderCell>}
                <TableHeaderCell>Status</TableHeaderCell>
              </tr>
            </TableHead>
            <tbody>
              {list.isLoading && <TableSkeleton rows={5} cols={showCost ? 7 : 6} />}
              {list.isError && <TableMessageRow colSpan={7}><ErrorPanelMark /><UiText>Production orders couldn&apos;t be loaded.</UiText> <Button size="sm" variant="ghost" onClick={() => list.refetch()}>Retry</Button></TableMessageRow>}
              {list.data?.productionOrders.map((o) => (
                <TableRow key={o.id} interactive data-testid="mo-row">
                  <TableCell className="whitespace-nowrap font-mono text-xs"><Link href={`/admin/manufacturing/production-orders/${o.id}`} className="underline-offset-4 hover:underline">{o.number}</Link></TableCell>
                  <TableCell>{o.product.name}</TableCell>
                  <TableCell><UiText>{o.inHouse ? "In-house" : o.producer?.displayName}</UiText></TableCell>
                  <TableCell align="right" className="tabular-nums">{o.plannedUnits.toLocaleString(DISPLAY_LOCALE)}</TableCell>
                  <TableCell className="whitespace-nowrap tabular-nums">{o.expectedDate ?? "—"}</TableCell>
                  {showCost && <TableCell align="right" className="tabular-nums">{o.planned ? formatPrice(o.planned.totalCost) : "—"}</TableCell>}
                  <TableCell><Badge variant={MO_STATUS_BADGE[o.status]}>{upperFirst(say(MO_STATUS_LABEL[o.status]))}</Badge></TableCell>
                </TableRow>
              ))}
            </tbody>
          </Table>
        </HScrollShadow>
        {list.data?.productionOrders.length === 0 && <EmptyState icon={Factory} title="No production runs" description={status || q ? "Nothing matches these filters." : "Plan your first production run."} />}
      </Card>
      {creating && <ProductionOrderModal onClose={() => setCreating(false)} />}
    </ListPage>
  );
}

function SetupNotice({ canSetUp }: { canSetUp: boolean }) {
  const queryClient = useQueryClient();
  const run = useMutation({
    mutationFn: mfg.setupManufacturing,
    onSuccess: () => { void queryClient.invalidateQueries({ queryKey: mfg.manufacturingKeys.all }); toast.success("Manufacturing is set up"); },
    onError: (err) => toast.error(getErrorMessage(err, "Set-up failed")),
  });
  return (
    <Alert variant="warning" title="Manufacturing isn't set up yet" action={canSetUp ? <Button size="sm" loading={run.isPending} onClick={() => run.mutate()} data-testid="mfg-setup">Set up</Button> : undefined}>
      <UiText>{canSetUp ? "It adds the work-in-progress and production-cost accounts and the default cost categories." : "It adds the work-in-progress and production-cost accounts and the default cost categories. Ask the owner to set it up."}</UiText>
    </Alert>
  );
}

let k = 0;

function ProductionOrderModal({ onClose }: { onClose: () => void }) {
  const say = useUiWords();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [product, setProduct] = useState<ProducibleProduct | null>(null);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [producer, setProducer] = useState("");
  const [bomId, setBomId] = useState("");
  const [expectedDate, setExpectedDate] = useState("");
  const [terms, setTerms] = useState("");
  const [costs, setCosts] = useState<Array<{ key: number; categoryId: string; amount: string; basis: string }>>([]);
  const [rate, setRate] = useState("");
  const [addingProducer, setAddingProducer] = useState(false);
  const { can } = useCapabilities();
  const setup = useQuery({ queryKey: mfg.manufacturingKeys.status(), queryFn: mfg.manufacturingStatus });
  const suppliers = useQuery({ queryKey: purchasingApi.purchasingKeys.suppliers({ status: "ACTIVE" }), queryFn: () => purchasingApi.listSuppliers({ status: "ACTIVE", pageSize: 200 }) });
  const boms = useQuery({ queryKey: mfg.manufacturingKeys.boms({ productId: product?.id, status: "APPROVED" }), queryFn: () => mfg.listBoms({ productId: product!.id, status: "APPROVED" }), enabled: Boolean(product) });
  const categories = useQuery({ queryKey: mfg.manufacturingKeys.categories(), queryFn: () => mfg.listCostCategories(true) });
  const lines = Object.entries(qty).filter(([, n]) => n > 0).map(([variantId, plannedQty]) => ({ variantId, plannedQty }));
  const units = lines.reduce((n, l) => n + l.plannedQty, 0);
  // The making rate becomes one planned cost: contract manufacturing for a producer, sewing for in-house work.
  const rateCategory = categories.data?.categories.find((c) => c.code === (producer && producer !== "IN_HOUSE" ? "CMT" : "SEWING"));
  const rateValue = rate.trim() === "" ? null : Number(rate);
  const rateValid = rateValue === null || (Number.isFinite(rateValue) && rateValue >= 0);
  const rateCost = rateValue && rateCategory && units > 0 ? { categoryId: rateCategory.id, amount: Math.round(rateValue * units * 100) / 100, basis: `${units.toLocaleString(DISPLAY_LOCALE)} pcs × ${rateValue.toLocaleString(DISPLAY_LOCALE)}` } : null;
  const valid = product && lines.length > 0 && rateValid && costs.every((c) => c.categoryId && c.amount.trim() !== "" && Number(c.amount) >= 0);
  const create = useMutation({
    mutationFn: () =>
      mfg.createProductionOrder({
        productId: product!.id,
        producerSupplierId: producer && producer !== "IN_HOUSE" ? producer : null,
        bomId: bomId || null,
        expectedDate: expectedDate || null,
        terms: terms.trim() || null,
        lines,
        plannedCosts: [...(rateCost ? [rateCost] : []), ...costs.map((c) => ({ categoryId: c.categoryId, amount: Number(c.amount), basis: c.basis.trim() || null }))],
      }),
    onSuccess: (o) => { void queryClient.invalidateQueries({ queryKey: mfg.manufacturingKeys.all }); toast.success(fill(say("{number} saved as a draft"), { number: o.number })); router.push(`/admin/manufacturing/production-orders/${o.id}`); },
    onError: (err) => toast.error(getErrorMessage(err, "The production run couldn't be saved")),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title="New production run"
      description="Saved as a draft: materials are worked out from the bill of materials; approve it to start."
      widthClassName="max-w-4xl"
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={create.isPending} disabled={!valid} onClick={() => create.mutate()} data-testid="save-mo">Save draft</Button></>}
    >
      <div className="space-y-5">
        {/* A store's first run: the set-up (accounts and cost categories) is one tap, here rather than a dead end. */}
        {setup.data && mfg.needsManufacturingSetup(setup.data) && <SetupNotice canSetUp={can("finance.configure")} />}
        <Field htmlFor="mo-product" label="Product to make" required><ProductPicker value={product} onChange={(p) => { setProduct(p); setQty({}); setBomId(""); }} /></Field>
        {product && (
          <>
            <div className="space-y-2">
              <p className="text-sm font-medium text-fg"><UiText>Quantities by size and colour</UiText></p>
              <SizeColorGrid product={product} quantities={qty} onChange={(id, n) => setQty((q) => ({ ...q, [id]: n }))} />
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field htmlFor="mo-producer" label="Made by">
                <Select id="mo-producer" value={producer} onChange={(e) => { if (e.target.value === "__NEW__") setAddingProducer(true); else setProducer(e.target.value); }}>
                  <option value=""><UiText>Choose…</UiText></option>
                  <option value="IN_HOUSE"><UiText>In-house (our own workers)</UiText></option>
                  {suppliers.data?.suppliers.map((s) => <option key={s.id} value={s.id}>{s.displayName} ({s.code})</option>)}
                  {can("suppliers.manage") && <option value="__NEW__"><UiText>+ Add a tailor or factory…</UiText></option>}
                </Select>
              </Field>
              <Field htmlFor="mo-bom" label="Bill of materials" hint={boms.data && !boms.data.boms.length ? "No approved version yet — materials can be planned by hand later." : undefined}>
                <Select id="mo-bom" value={bomId} onChange={(e) => setBomId(e.target.value)}>
                  <option value=""><UiText>None</UiText></option>
                  {boms.data?.boms.map((b) => <option key={b.id} value={b.id}><UiText>Version {b.version}{b.name ? ` · ${b.name}` : ""}</UiText></option>)}
                </Select>
              </Field>
              <Field htmlFor="mo-expected" label="Expected delivery"><Input id="mo-expected" type="date" value={expectedDate} onChange={(e) => setExpectedDate(e.target.value)} /></Field>
            </div>
            {addingProducer && <NewProducer onCancel={() => setAddingProducer(false)} onAdded={(id) => { setAddingProducer(false); setProducer(id); }} />}
            <Field
              htmlFor="mo-rate"
              label="Making rate per piece"
              hint={rateCost ? fill(say("Planned {what}: {amount} ({how})"), { what: rateCategory?.name.toLowerCase() ?? "", amount: formatPrice(rateCost.amount), how: rateCost.basis }) : !rateValid ? "Type a number, e.g. 120" : rate.trim() && !rateCategory ? "Set up manufacturing first to plan this cost." : "What you pay to cut and sew one piece. Optional."}
            >
              <Input id="mo-rate" inputMode="decimal" className="sm:max-w-xs" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="e.g. 120" data-testid="mo-rate" />
            </Field>
            <Field htmlFor="mo-terms" label="Agreed rate & terms" hint="As agreed with the producer, e.g. 45 per piece, 50% advance."><Textarea id="mo-terms" rows={2} value={terms} onChange={(e) => setTerms(e.target.value)} /></Field>
            <div className="space-y-2">
              <p className="text-sm font-medium text-fg"><UiText>Other planned costs (besides materials)</UiText></p>
              {costs.map((c) => (
                <div key={c.key} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-end gap-2 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)_minmax(0,1.2fr)_auto]">
                  <Select aria-label={say("Cost category")} value={c.categoryId} onChange={(e) => setCosts((cs) => cs.map((x) => (x.key === c.key ? { ...x, categoryId: e.target.value } : x)))}>
                    <option value=""><UiText>Category…</UiText></option>
                    {categories.data?.categories.map((cat) => <option key={cat.id} value={cat.id}>{cat.name}</option>)}
                  </Select>
                  <Input aria-label={say("Amount")} inputMode="decimal" value={c.amount} onChange={(e) => setCosts((cs) => cs.map((x) => (x.key === c.key ? { ...x, amount: e.target.value } : x)))} placeholder="Amount" />
                  <Input aria-label={say("How it was estimated")} className="max-sm:col-span-2 max-sm:row-start-2" value={c.basis} onChange={(e) => setCosts((cs) => cs.map((x) => (x.key === c.key ? { ...x, basis: e.target.value } : x)))} placeholder="e.g. 1,000 × 45" />
                  <IconButton aria-label={say("Remove cost")} onClick={() => setCosts((cs) => cs.filter((x) => x.key !== c.key))}><Trash2 className="h-4 w-4" /></IconButton>
                </div>
              ))}
              <Button size="sm" variant="outline" onClick={() => setCosts((cs) => [...cs, { key: ++k, categoryId: "", amount: "", basis: "" }])}><Plus className="h-4 w-4" /> Planned cost</Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

/** A tailor, workshop or factory added from the run form — saved as a supplier (it is paid through payables like one). */
function NewProducer({ onCancel, onAdded }: { onCancel: () => void; onAdded: (id: string) => void }) {
  const say = useUiWords();
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const add = useMutation({
    mutationFn: () => purchasingApi.createSupplier({ legalName: name.trim(), displayName: name.trim(), phone: phone.trim() || null, address: {}, notes: "Makes our products (added from a production run)" }),
    onSuccess: (s) => { void queryClient.invalidateQueries({ queryKey: purchasingApi.purchasingKeys.all }); toast.success(fill(say("{name} added"), { name: s.displayName })); onAdded(s.id); },
    onError: (err) => toast.error(getErrorMessage(err, "Couldn't add them")),
  });
  return (
    <div className="ui-inset space-y-3 p-4" data-testid="new-producer">
      <p className="text-sm font-medium text-fg"><UiText>New tailor or factory</UiText></p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field htmlFor="np-name" label="Name" required><Input id="np-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Rahim Tailors" /></Field>
        <Field htmlFor="np-phone" label="Phone"><Input id="np-phone" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
      </div>
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button size="sm" loading={add.isPending} disabled={name.trim().length < 2} onClick={() => add.mutate()} data-testid="np-save">Add</Button>
      </div>
    </div>
  );
}
