"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, ExternalLink, PackageCheck, Truck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { EmptyState, ErrorState } from "@/components/ui/empty-state";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { toast } from "@/components/ui/toast";
import { useCapability } from "@/hooks/use-capability";
import { describeApiError } from "@/lib/api-client";
import {
  type CourierDesk as Desk,
  type DeskHandover,
  STEADFAST_PANEL_PAYMENTS_URL,
  getCourierDesk,
  getPoliceStations,
  requestPickup,
  resolveHandoverParcel,
  returnStatusLabel,
  savePickupSettings,
} from "@/lib/api/admin-courier";
import { formatStoreDateTime } from "@/lib/format";
import { DeskGroup, DeskRow, DeskSection, ago, money } from "./desk-parts";
import { UiText } from "@/components/ui/ui-text";

const APPROVAL_WORDS: Record<string, string> = {
  delivered_approval_pending: "Rider says delivered",
  partial_delivered_approval_pending: "Rider says part delivered",
  cancelled_approval_pending: "Rider says cancelled",
  unknown_approval_pending: "Rider marked it unknown",
};

/**
 * Courier desk (docs/COURIER_BRIDGE.md §3.2): everything Steadfast needs from a person, phone-first. The panel-only work is
 * listed with the panel one tap away; each item leaves the list by itself once Steadfast reports it done.
 */
export function CourierDesk() {
  const q = useQuery({ queryKey: ["courier-desk"], queryFn: ({ signal }) => getCourierDesk({ signal }), refetchInterval: 60_000 });
  if (q.isError) return <ErrorState description={describeApiError(q.error, "The courier desk didn't load.")} onRetry={() => void q.refetch()} />;
  if (q.isLoading || !q.data) {
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Loading the courier desk">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-40 animate-pulse rounded-2xl bg-accent/[0.04]" />
        ))}
      </div>
    );
  }
  const d = q.data;
  if (!d.connected) {
    return (
      <EmptyState
        icon={Truck}
        title="Steadfast isn't connected"
        description="Add this store's Steadfast API keys to see its parcels, returns and payouts here."
        action={
          <Link href="/admin/settings?pane=integrations" className="text-sm font-medium text-fg underline underline-offset-4">
            <UiText>Open Settings › Integrations</UiText>
          </Link>
        }
      />
    );
  }
  return <DeskBody d={d} />;
}

function DeskBody({ d }: { d: Desk }) {
  const panelCount = d.panel.approvals.length + d.panel.cancelRequests.length + d.panel.tellCourier.length + d.panel.codCutOnTheWay.length;
  return (
    <div className="space-y-4">
      {!d.webhookAlive && (
        <div className="flex gap-2 rounded-xl border border-warning-line bg-warning-soft p-3 text-sm text-warning-fg" role="status" data-testid="webhook-quiet">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <p>
            <UiText>Steadfast hasn&apos;t sent an update in 3 days. In the Steadfast panel, check that the webhook (Notify URL) points at this store — without it, cancel
            requests, returns and panel changes don&apos;t reach this page.</UiText>
          </p>
        </div>
      )}

      <nav aria-label="Jump to" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        <JumpChip href="#panel" label="Do in Steadfast" count={panelCount} urgent={panelCount > 0} />
        <JumpChip href="#returns" label="Returns" count={d.returns.missingCount} urgent={d.returns.missingCount > 0} />
        {d.money.balance !== null && <JumpChip href="#money" label="Money" />}
        <JumpChip href="#pickup" label="Pickup" />
      </nav>

      <PanelSection d={d} count={panelCount} />
      <ReturnsSection d={d} />
      {(d.money.balance !== null || d.money.error) && <MoneySection d={d} />}
      <PickupSection d={d} />
    </div>
  );
}

function JumpChip({ href, label, count, urgent }: { href: string; label: string; count?: number; urgent?: boolean }) {
  return (
    <a
      href={href}
      className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full bg-surface px-3.5 text-sm font-medium text-fg ring-1 ring-inset ring-line-subtle hover:bg-surface-hover"
    >
      <UiText>{label}</UiText>
      {count !== undefined && <span className={urgent ? "rounded-full bg-warning-soft px-1.5 text-xs tabular-nums text-warning-fg" : "text-xs tabular-nums text-fg-muted"}>{count}</span>}
    </a>
  );
}

function PanelSection({ d, count }: { d: Desk; count: number }) {
  return (
    <DeskSection id="panel" title="Do in the Steadfast panel" count={count} hint="Only the panel can do these. Each one leaves this list by itself once Steadfast reports it." testId="desk-panel">
      {count === 0 ? (
        <p className="flex items-center gap-2 text-sm text-fg-muted">
          <CheckCircle2 size={16} className="text-success-fg" aria-hidden="true" /> <UiText>Nothing waiting in the panel.</UiText>
        </p>
      ) : (
        <>
          <DeskGroup
            testId="desk-cancel-requests"
            title="Courier asked to cancel"
            why="Call the customer first. To keep the sale, answer the rider in the panel; to let it go, approve the cancel there."
            rows={d.panel.cancelRequests}
            render={(o) => <DeskRow order={o} tone="warning" detail={<>{o.cancelNote ? `“${o.cancelNote}”` : "No reason given"} · {ago(o.cancelAt)}</>} />}
          />
          <DeskGroup
            testId="desk-cod-cut"
            title="COD lowered on the way"
            why="The rider or hub cut the amount — usually a refusal or a bargain. A call now can save the sale."
            rows={d.panel.codCutOnTheWay}
            render={(o) => (
              <DeskRow
                order={o}
                tone="warning"
                detail={
                  <>
                    <span className="tabular-nums">{money(o.codBooked)}</span> → <span className="font-semibold tabular-nums">{money(o.codNow)}</span>
                    {o.codSource === "MERCHANT" ? " in the panel" : " by the courier"} · {ago(o.codAt)}
                  </>
                }
              />
            )}
          />
          <DeskGroup
            testId="desk-tell-courier"
            title="Change in the panel"
            why="Changed here after booking. Make the same change in the panel."
            rows={d.panel.tellCourier}
            render={(o) => (
              <DeskRow
                order={o}
                detail={
                  <>
                    {o.updateNote}
                    {o.waitingFor ? <span className="block text-xs text-fg-muted">Clears by itself when Steadfast shows the new {o.waitingFor.join(", ")}.</span> : null}
                  </>
                }
              />
            )}
          />
          <DeskGroup
            testId="desk-approvals"
            title="Waiting for approval"
            why="The rider reported an outcome that Steadfast or you still need to approve."
            rows={d.panel.approvals}
            render={(o) => <DeskRow order={o} detail={<>{APPROVAL_WORDS[o.courierStatus ?? ""] ?? o.courierStatus} · COD {money(o.codNow ?? o.codBooked ?? o.total)}</>} />}
          />
        </>
      )}
    </DeskSection>
  );
}

function ReturnsSection({ d }: { d: Desk }) {
  const coming = d.returns.coming;
  return (
    <DeskSection
      id="returns"
      title="Returns"
      hint="Steadfast marks a return list accepted before anyone scans it. Scan every parcel in Returns in — a parcel left here was handed back on paper but not found."
      testId="desk-returns"
    >
      {d.returns.handovers.length === 0 ? (
        <p className="text-sm text-fg-muted"><UiText>No return lists from Steadfast in the last 30 days.</UiText></p>
      ) : (
        <ul className="space-y-2">
          {d.returns.handovers.map((h) => (
            <HandoverRow key={h.id} h={h} />
          ))}
        </ul>
      )}
      {coming.length > 0 && (
        <DeskGroup
          testId="desk-coming-back"
          title="On the way back"
          why="Steadfast has started these returns; scan them when they arrive."
          rows={coming}
          render={(o) => <DeskRow order={o} detail={<>{returnStatusLabel(o.returnStatus)} · {ago(o.returnStatusAt)}</>} />}
        />
      )}
      <Link href="/admin/orders/returns-in" className={`${buttonVariants({ variant: "outline", size: "sm" })} mt-4`}>
        <PackageCheck size={14} aria-hidden="true" /> <UiText>Scan returns in</UiText>
      </Link>
    </DeskSection>
  );
}

function HandoverRow({ h }: { h: DeskHandover }) {
  const all = h.missing.length === 0;
  return (
    <li className="rounded-xl ring-1 ring-inset ring-line-subtle" data-testid="desk-handover">
      <details open={!all && h.missing.length <= 5} className="group">
        <summary className="flex min-h-[44px] cursor-pointer list-none items-center gap-3 px-3 py-2">
          <span className="min-w-0 flex-1">
            <span className="text-sm font-medium text-fg">{formatStoreDateTime(h.acceptedAt)}</span>
            <span className="block text-xs text-fg-muted">
              {h.itemCount} parcel{h.itemCount === 1 ? "" : "s"} handed back · {h.scanned} scanned{h.resolved ? ` · ${h.resolved} checked` : ""}
            </span>
          </span>
          {all ? <Badge variant="success"><UiText>All in</UiText></Badge> : <Badge variant="warning">{h.missing.length} not scanned</Badge>}
        </summary>
        {!all && (
          <ul className="divide-y divide-line-subtle border-t border-line-subtle">
            {h.missing.map((p) => (
              <MissingParcel key={p.id} p={p} />
            ))}
          </ul>
        )}
      </details>
    </li>
  );
}

function MissingParcel({ p }: { p: DeskHandover["missing"][number] }) {
  const canScan = useCapability("parcels.scan");
  const qc = useQueryClient();
  const [note, setNote] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => resolveHandoverParcel(p.id, note ?? ""),
    onSuccess: async () => {
      toast.success("Noted");
      setNote(null);
      await qc.invalidateQueries({ queryKey: ["courier-desk"] });
    },
    onError: (err) => toast.error(describeApiError(err, "Couldn't save the note")),
  });
  return (
    <li className="px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {p.orderId ? (
          <Link href={`/admin/orders/${p.orderId}`} className="text-sm font-medium text-fg underline-offset-2 hover:underline">
            {p.orderNumber}
          </Link>
        ) : (
          <span className="text-sm font-medium text-fg">{p.invoice ?? `Parcel ${p.consignmentId}`}</span>
        )}
        <span className="min-w-0 truncate text-sm text-fg-muted">{p.customerName ?? "Not an order on this site"}</span>
        {canScan && note === null && (
          <Button variant="ghost" size="sm" className="ml-auto" onClick={() => setNote("")}>
            Checked
          </Button>
        )}
      </div>
      {note !== null && (
        <form
          className="mt-2 flex flex-col gap-2 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (note.trim().length >= 3) save.mutate();
          }}
        >
          <Input aria-label="What you found" autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Rider still has it / found on the shelf" maxLength={500} />
          <div className="flex gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => setNote(null)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={note.trim().length < 3} loading={save.isPending}>
              Save
            </Button>
          </div>
        </form>
      )}
    </li>
  );
}

function MoneySection({ d }: { d: Desk }) {
  const ready = d.money.payouts.filter((p) => p.status === "ready");
  return (
    <DeskSection id="money" title="Money with Steadfast" testId="desk-money">
      {d.money.error ? (
        <p className="text-sm text-danger-fg">{d.money.error}</p>
      ) : (
        <>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-xs text-fg-muted"><UiText>Balance</UiText></p>
              <p className="text-2xl font-semibold tabular-nums text-fg" data-testid="desk-balance">
                {money(d.money.balance)}
              </p>
              {d.money.lastPayoutRequestAt && <p className="text-xs text-fg-muted">Last payout asked {ago(d.money.lastPayoutRequestAt)}</p>}
            </div>
            <a href={STEADFAST_PANEL_PAYMENTS_URL} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline", size: "sm" })}>
              <ExternalLink size={13} aria-hidden="true" /> <UiText>Ask for a payout</UiText>
            </a>
          </div>
          <p className="mt-2 text-xs text-fg-muted"><UiText>Steadfast takes payout requests in its panel only. A paid payout comes into the books by itself.</UiText></p>
          {d.money.payouts.length > 0 && (
            <ul className="mt-3 divide-y divide-line-subtle rounded-xl ring-1 ring-inset ring-line-subtle">
              {d.money.payouts.map((p) => (
                <li key={p.id} className="flex items-center gap-3 px-3 py-2.5">
                  <span className="min-w-0 flex-1">
                    <span className="text-sm font-medium tabular-nums text-fg">{money(p.net ?? p.amount)}</span>
                    <span className="block text-xs text-fg-muted">
                      {p.id}
                      {p.paidAt ? ` · paid ${p.paidAt.slice(0, 10)}` : p.createdAt ? ` · ${p.createdAt.slice(0, 10)}` : ""}
                    </span>
                  </span>
                  <Badge variant={p.status === "paid" ? "success" : p.status === "ready" ? "info" : "neutral"}>{p.status ?? "—"}</Badge>
                </li>
              ))}
            </ul>
          )}
          {ready.length > 0 && <p className="mt-2 text-xs text-info-fg">{ready.length} payout{ready.length === 1 ? " is" : "s are"} ready — Steadfast sends it on its schedule.</p>}
        </>
      )}
    </DeskSection>
  );
}

function PickupSection({ d }: { d: Desk }) {
  const canCourier = useCapability("courier.manage");
  const canSettings = useCapability("settings.manage");
  const [editing, setEditing] = useState(false);
  return (
    <DeskSection id="pickup" title="Pickup" testId="desk-pickup">
      {d.pickups.configured && !editing ? (
        <>
          <p className="text-sm text-fg">
            {d.pickups.address}
            {d.pickups.stationName ? <span className="text-fg-muted"> · {d.pickups.stationName}</span> : null}
          </p>
          {!d.pickups.addressId && (
            <p className="mt-2 rounded-xl border border-warning-line bg-warning-soft p-3 text-sm text-warning-fg" role="status" data-testid="pickup-address-id-missing">
              Steadfast now needs your account&apos;s address ID, and refuses a pickup without it. {canSettings ? "Add it under Change pickup place." : "Ask an owner to add it."}
            </p>
          )}
          {canSettings && (
            <button type="button" className="mt-1 min-h-[44px] text-sm text-info-fg hover:underline" onClick={() => setEditing(true)}>
              <UiText>Change pickup place</UiText>
            </button>
          )}
          {canCourier && <PickupForm />}
          <AutoPickupNote auto={d.pickups.auto} canSettings={canSettings} />
        </>
      ) : canSettings ? (
        <PickupSettingsForm initial={d.pickups} onDone={() => setEditing(false)} cancellable={d.pickups.configured} />
      ) : (
        <p className="text-sm text-fg-muted"><UiText>Ask an owner to set the pickup place before calling a pickup from here.</UiText></p>
      )}
      {d.pickups.recent.length > 0 && (
        <div className="mt-4">
          <p className="mb-1 text-xs font-medium text-fg-muted"><UiText>Recent pickups</UiText></p>
          <ul className="space-y-1 text-sm text-fg">
            {d.pickups.recent.map((p, i) => (
              <li key={`${p.at}-${i}`}>
                {formatStoreDateTime(p.at)}
                <span className="text-fg-muted">{p.location ? ` · ${p.location}` : ""}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </DeskSection>
  );
}

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** The daily automatic pickup, in one line: when it goes, or that it is off (set in Settings › Integrations › Steadfast). */
function AutoPickupNote({ auto, canSettings }: { auto: Desk["pickups"]["auto"]; canSettings: boolean }) {
  const hour = Math.floor(auto.time / 60);
  const time = `${hour % 12 || 12}:${String(auto.time % 60).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
  const days = auto.days.length === 7 ? "every day" : auto.days.map((d) => DAY_LABELS[d]).join(", ");
  return (
    <p className="mt-3 text-sm text-fg-muted" data-testid="auto-pickup-note">
      {auto.on ? (
        <>
          <span className="text-fg"><UiText>Automatic pickup is on</UiText></span> — asked at {time}, {days}
          {auto.minParcels > 1 ? `, when ${auto.minParcels} or more parcels are waiting` : ", when parcels are waiting"}.
        </>
      ) : (
        "Automatic daily pickup is off."
      )}
      {canSettings && (
        <>
          {" "}
          <Link href="/admin/settings?pane=integrations" className="text-info-fg hover:underline">
            <UiText>Change in Settings</UiText>
          </Link>
        </>
      )}
    </p>
  );
}

function PickupForm() {
  const [qty, setQty] = useState("10");
  const qc = useQueryClient();
  const send = useMutation({
    mutationFn: () => requestPickup({ quantity: Number(qty) }),
    onSuccess: async (r) => {
      toast.success(`Pickup asked for ${r.location}`);
      await qc.invalidateQueries({ queryKey: ["courier-desk"] });
    },
    onError: (err) => toast.error(describeApiError(err, "Steadfast didn't take the pickup")),
  });
  const n = Number(qty);
  return (
    <form
      className="mt-3 flex items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (Number.isInteger(n) && n >= 1) send.mutate();
      }}
    >
      <Field htmlFor="pickup-qty" label="Parcels ready" className="w-32">
        <Input id="pickup-qty" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, ""))} className="tabular-nums" />
      </Field>
      <Button type="submit" disabled={!Number.isInteger(n) || n < 1} loading={send.isPending}>
        <Truck size={15} aria-hidden="true" /> Call a pickup
      </Button>
    </form>
  );
}

function PickupSettingsForm({ initial, onDone, cancellable }: { initial: Desk["pickups"]; onDone: () => void; cancellable: boolean }) {
  const qc = useQueryClient();
  const stations = useQuery({ queryKey: ["police-stations"], queryFn: ({ signal }) => getPoliceStations({ signal }), staleTime: 86_400_000, retry: 1 });
  const options = useMemo(() => {
    const map = new Map<string, { id: number; name: string }>();
    for (const d of stations.data?.districts ?? []) for (const s of d.stations) map.set(`${s.name}, ${d.district}`, s);
    return map;
  }, [stations.data]);
  const [address, setAddress] = useState(initial.address ?? "");
  const [phone, setPhone] = useState(initial.phone ?? "");
  const [station, setStation] = useState(initial.stationName ?? "");
  const [addressId, setAddressId] = useState(initial.addressId ? String(initial.addressId) : "");
  const picked = options.get(station);
  const save = useMutation({
    mutationFn: () => savePickupSettings({ address: address.trim(), phone: phone.trim(), stationId: picked!.id, stationName: station, addressId: Number(addressId) }),
    onSuccess: async () => {
      toast.success("Pickup place saved");
      await qc.invalidateQueries({ queryKey: ["courier-desk"] });
      onDone();
    },
    onError: (err) => toast.error(describeApiError(err, "Couldn't save the pickup place")),
  });
  const valid = address.trim().length >= 5 && /^(\+?880)?0?1[3-9]\d{8}$/.test(phone.trim()) && Boolean(picked) && Number(addressId) > 0;
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) save.mutate();
      }}
      data-testid="pickup-settings"
    >
      <p className="text-sm text-fg-muted"><UiText>Where Steadfast&apos;s rider collects parcels. Set it once; then &ldquo;Call a pickup&rdquo; is one tap.</UiText></p>
      <Field htmlFor="pickup-address" label="Pickup address" required>
        <Input id="pickup-address" value={address} onChange={(e) => setAddress(e.target.value)} autoComplete="street-address" maxLength={400} />
      </Field>
      <Field htmlFor="pickup-phone" label="Phone the rider calls" required>
        <Input id="pickup-phone" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="tel" placeholder="01XXXXXXXXX" />
      </Field>
      <Field htmlFor="pickup-station" label="Police station" required hint={stations.isError ? "Couldn't load Steadfast's list — try again later." : undefined}>
        <SearchableSelect id="pickup-station" value={station} onChange={setStation} options={[...options.keys()]} placeholder={stations.isLoading ? "Loading…" : "Search thana"} disabled={!options.size} />
      </Field>
      <Field htmlFor="pickup-address-id" label="Steadfast address ID" required hint="Your Steadfast account's number (digits only, not the letter ID shown in the panel). Steadfast refuses a pickup without it; ask Steadfast support for it if you don't have it.">
        <Input id="pickup-address-id" value={addressId} onChange={(e) => setAddressId(e.target.value.replace(/\D/g, ""))} inputMode="numeric" autoComplete="off" className="tabular-nums" />
      </Field>
      <div className="flex justify-end gap-2">
        {cancellable && (
          <Button type="button" variant="ghost" size="sm" onClick={onDone}>
            Cancel
          </Button>
        )}
        <Button type="submit" size="sm" disabled={!valid} loading={save.isPending}>
          Save pickup place
        </Button>
      </div>
    </form>
  );
}
