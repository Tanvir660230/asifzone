"use client";

import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArchiveRestore, Download, FileUp, Megaphone, Pencil, Plus } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableCell, TableHead, TableHeaderCell, TableRow } from "@/components/ui/table";
import { toast } from "@/components/ui/toast";
import { EmptyState } from "@/components/admin/empty-state";
import { ModuleTabs } from "@/components/admin/module-tabs";
import { ListPage } from "@/components/admin/patterns/list-page";
import { SummaryStrip } from "@/components/admin/summary-strip";
import { useCapabilities } from "@/hooks/use-capability";
import { getErrorMessage } from "@/lib/api-client";
import * as financeApi from "@/lib/api/finance";
import * as booksApi from "@/lib/api/finance-books";
import type { AdCampaign, UnlinkedAdTag } from "@/lib/api/finance-books";
import { formatBookDate, formatPrice, formatPriceWhole, countLabel } from "@/lib/format";
import { PermissionState } from "@/components/admin/permission-state";
import { UiText } from "@/components/ui/ui-text";

const today = () => new Date().toLocaleDateString("en-CA");
/** The month before `date` (YYYY-MM) — the month-end check looks at the month that just ended. */
const previousMonth = (date: string) => {
  const d = new Date(`${date.slice(0, 7)}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - 1);
  return d.toISOString().slice(0, 7);
};

/** Blueprint P0.7 (Q16 = A, Q-E): a month is Final only when every campaign that spent in it (or the month before) has each
 * day recorded — real spend, or a zero a person confirmed. This lists what is still missing for the month that ended. */
function MissingDays({ month, canConfirm, onConfirm }: { month: string; canConfirm: boolean; onConfirm: (gap: { campaignId: string; name: string; missing: string[] }) => void }) {
  const q = useQuery({ queryKey: financeApi.alertKeys.monthEnd(month), queryFn: () => financeApi.getMonthEnd(month) });
  const gaps = q.data?.adGaps ?? [];
  if (q.isLoading || q.isError || !gaps.length) return null;
  return (
    <Alert variant="warning" title={`${month}: ${countLabel(gaps.reduce((s, g) => s + g.missing.length, 0), "campaign day")} without spend or a confirmed zero`} className="items-start">
      <p><UiText>The month stays Draft and can&rsquo;t be shared until each day has its spend, or someone confirms it spent nothing.</UiText></p>
      <ul className="mt-2 space-y-1.5" data-testid="ad-gaps">
        {gaps.map((g) => (
          <li key={g.campaignId} className="flex flex-wrap items-center gap-2">
            <span className="min-w-0 flex-1 text-fg">{g.name} <span className="text-fg-muted">· {countLabel(g.missing.length, "day")}: {g.missing.slice(0, 4).map(formatBookDate).join(", ")}{g.missing.length > 4 ? "…" : ""}</span></span>
            {canConfirm && <Button size="sm" variant="outline" onClick={() => onConfirm(g)}>Confirm no spend</Button>}
          </li>
        ))}
      </ul>
    </Alert>
  );
}

/** Visitors arrive from Meta with the campaign's id as utm_campaign. Until a campaign carries that id, its orders can't be
 * counted (it shows 0 orders) — this card names each unclaimed id with what it brought, and links it in one step. */
function UnlinkedTags({ tags, campaigns, canLink, onLinked }: { tags: UnlinkedAdTag[]; campaigns: AdCampaign[]; canLink: boolean; onLinked: () => void }) {
  const [choice, setChoice] = useState<Record<string, string>>({});
  const link = useMutation({
    // A campaign without its Meta id takes the tag as its id; one that has it (imported from Meta / TikTok) keeps the
    // id the spend comes in by and remembers the tag beside it.
    mutationFn: ({ tag, campaignId }: { tag: string; campaignId: string }) => {
      const c = campaigns.find((x) => x.id === campaignId);
      return booksApi.updateCampaign(campaignId, c?.externalId ? { utmTags: [...(c.utmTags ?? []), tag] } : { externalId: tag });
    },
    onSuccess: () => { toast.success("Linked — its orders now count for the campaign"); onLinked(); },
    onError: (e) => toast.error(getErrorMessage(e, "Couldn't link the tag")),
  });
  const open = campaigns.filter((c) => !c.archivedAt);
  return (
    <Card className="p-0" data-testid="unlinked-ad-tags">
      <div className="space-y-1 px-5 pt-4 sm:px-6">
        <h2 className="ui-subheading"><UiText>Ad visits not linked to a campaign</UiText></h2>
        <p className="text-sm text-fg-muted"><UiText>Each ad link carries a campaign tag (utm_campaign). Pick the campaign each tag belongs to and its visits and orders start counting for it.</UiText></p>
      </div>
      <ul className="mt-3 divide-y divide-line-subtle border-t border-line-subtle">
        {tags.map((t) => (
          <li key={t.tag} className="flex flex-wrap items-center gap-3 px-5 py-3 sm:px-6">
            <span className="min-w-0 flex-1">
              <span className="block font-mono text-sm text-fg">{t.tag}</span>
              <span className="block text-xs text-fg-muted tabular-nums"><UiText>{t.sessions.toLocaleString("en-US")} visits · {t.orders} order{t.orders === 1 ? "" : "s"}</UiText></span>
            </span>
            {canLink && open.length > 0 && (
              <span className="flex w-full gap-2 sm:w-auto">
                <Select aria-label={`Campaign for ${t.tag}`} className="min-w-0 flex-1 sm:w-56" value={choice[t.tag] ?? ""} onChange={(e) => setChoice((c) => ({ ...c, [t.tag]: e.target.value }))}>
                  <option value=""><UiText>Choose campaign…</UiText></option>
                  {open.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
                <Button size="sm" variant="outline" disabled={!choice[t.tag]} loading={link.isPending && link.variables?.tag === t.tag} onClick={() => link.mutate({ tag: t.tag, campaignId: choice[t.tag]! })}>Link</Button>
              </span>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** Owner's books §5: every campaign's daily spend — Meta's actual figure when connected, else the budget for the day —
 * booked out of the ad account, with the orders it brought and profit after ads. */
export default function AdSpendPage() {
  const { can, ready } = useCapabilities();
  const queryClient = useQueryClient();
  const allowed = can("finance.view");
  const t = today();
  const [from, setFrom] = useState(`${t.slice(0, 7)}-01`);
  const [to, setTo] = useState(t);
  const period = { from: from || undefined, to: to || undefined };
  const list = useQuery({ queryKey: booksApi.booksKeys.campaigns(period), queryFn: () => booksApi.listCampaigns(period), enabled: allowed && !(from && to && from > to) });
  const accounts = useQuery({ queryKey: financeApi.financeKeys.accounts(), queryFn: financeApi.listFinancialAccounts, enabled: allowed });
  const adAccounts = (accounts.data?.financialAccounts ?? []).filter((a) => a.kind === "AD_PLATFORM" && a.isActive);
  const [editing, setEditing] = useState<AdCampaign | "new" | null>(null);
  const [spendFor, setSpendFor] = useState<AdCampaign | null>(null);
  const [importing, setImporting] = useState(false);
  const [zeroFor, setZeroFor] = useState<{ campaignId: string; name: string; missing: string[] } | null>(null);
  const archive = useMutation({
    mutationFn: (c: AdCampaign) => booksApi.setCampaignArchived(c.id, { archived: !c.archivedAt }),
    onSuccess: (r) => { toast.success(r.archivedAt ? "Archived — it no longer counts for the month-end ad check" : "Back in the month-end ad check"); refresh(); },
    onError: (e) => toast.error(getErrorMessage(e, "The campaign couldn't be changed")),
  });
  const settings = useQuery({ queryKey: booksApi.centerKeys.settings(), queryFn: booksApi.getCenterSettings, enabled: allowed });
  // How far the ad spend is recorded (docs/FINANCE_ADD_COST.md §4): the same check the Spending page makes.
  const thisMonth = { from: `${t.slice(0, 7)}-01`, to: t };
  const recorded = useQuery({ queryKey: booksApi.spendingKey(thisMonth), queryFn: () => booksApi.getSpending(thisMonth), enabled: allowed });
  const behind = recorded.data?.adsMissingAfter ?? null;
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ["finance"] });
  const imported = (platform: string) => (r: booksApi.SpendImportResult) => {
    refresh();
    const bad = r.accounts.filter((a) => a.error);
    if (bad.length) toast.error(bad.map((a) => `${a.adAccountId}: ${a.error}`).join(" · "));
    else toast.success(`${platform} spend brought in: ${r.accounts.reduce((s, a) => s + a.days, 0)} campaign-days`);
  };
  const meta = useMutation({
    mutationFn: () => booksApi.importMetaSpend({ days: 7 }),
    onSuccess: imported("Meta"),
    onError: (e) => toast.error(getErrorMessage(e, "Meta's spend couldn't be read")),
  });
  const tiktok = useMutation({
    mutationFn: () => booksApi.importTikTokSpend({ days: 7 }),
    onSuccess: imported("TikTok"),
    onError: (e) => toast.error(getErrorMessage(e, "TikTok's spend couldn't be read")),
  });

  if (ready && !allowed) return <div><ModuleTabs /><PermissionState icon={Megaphone} page="Ad spend" /></div>;
  const d = list.data;
  return (
    <ListPage
      title="Ad spend"
      description="Each campaign's daily spend comes out of its ad account — Meta's or TikTok's real figure (with their tax) when connected, otherwise the budget until you enter what was spent."
      action={can("finance.transact") && (
        <div className="flex flex-wrap gap-2" data-phone-row>
          {d?.meta.connected && <Button size="sm" variant="outline" loading={meta.isPending} onClick={() => meta.mutate()} data-testid="import-meta"><Download className="h-4 w-4" /> Bring in Meta spend</Button>}
          {d?.tiktok?.connected && <Button size="sm" variant="outline" loading={tiktok.isPending} onClick={() => tiktok.mutate()} data-testid="import-tiktok"><Download className="h-4 w-4" /> Bring in TikTok spend</Button>}
          <Button size="sm" variant="outline" onClick={() => setImporting(true)} disabled={!adAccounts.length} data-testid="import-ad-csv"><FileUp className="h-4 w-4" /> Import Ads Manager file</Button>
          <Button size="sm" onClick={() => setEditing("new")} disabled={!adAccounts.length} data-testid="new-campaign"><Plus className="h-4 w-4" /> Campaign</Button>
        </div>
      )}
      className="space-y-6 max-sm:space-y-4"
    >
      {accounts.data && adAccounts.length === 0 && (
        <Alert variant="info" title="Add your ad account first">
          <UiText>Create a money account of type <strong><UiText>Ad account</UiText></strong> in <Link href="/admin/finance/accounts?new=account" className="text-accent hover:underline"><UiText>Money accounts</UiText></Link> (for Meta, its reference is the ad account id, act_…). Top it up with a transfer from bKash or the bank; spend is taken out of it day by day.</UiText>
        </Alert>
      )}
      {behind && (
        <Alert
          variant="warning"
          title={`Ad spend is recorded up to ${formatBookDate(behind)}`}
        >
          <UiText>Profit counts the days after it at no ad cost. In Ads Manager, export the days since with Day, Campaign name, Campaign ID and Amount spent, then import that file here.</UiText>
          {can("finance.transact") && adAccounts.length > 0 && <Button size="sm" className="mt-3 flex" onClick={() => setImporting(true)} data-testid="ads-behind-import"><FileUp className="h-4 w-4" /> Import the file</Button>}
        </Alert>
      )}
      {d && !d.meta.connected && (
        <p className="text-sm text-fg-muted"><UiText>Tip: connect <Link href="/admin/settings?pane=integrations" className="text-accent hover:underline"><UiText>Meta ad spend</UiText></Link> (and TikTok ad spend) in Settings › Integrations and the real daily spend comes in by itself.</UiText></p>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <Field htmlFor="ads-from" label="From" className="w-40"><Input id="ads-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field htmlFor="ads-to" label="To" className="w-40" error={from && to && from > to ? "Before From" : undefined}><Input id="ads-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>

      {allowed && <MissingDays month={previousMonth(t)} canConfirm={can("finance.post")} onConfirm={setZeroFor} />}

      {list.isLoading && <Skeleton className="h-40 w-full" />}
      {list.isError && <Alert variant="danger" loadFailed title="Campaigns couldn't be loaded" action={<Button size="sm" variant="outline" onClick={() => list.refetch()}>Retry</Button>}>{getErrorMessage(list.error, "")}</Alert>}
      {d && (
        <>
          <SummaryStrip
            className="mb-0"
            figures={[
              { label: "Spent in the period", value: formatPriceWhole(Math.round(d.totals.spend)), tone: "accent" },
              { label: "Orders from the ads", value: String(d.totals.orders) },
              { label: "Sales from the ads", value: formatPriceWhole(Math.round(d.totals.revenue)) },
              // What one order cost in ads (design wave D14): the figure an ad is judged by before its profit settles.
              { label: "Ad cost per order", value: d.totals.orders > 0 ? formatPriceWhole(Math.round(d.totals.spend / d.totals.orders)) : "—" },
            ]}
          />
          {(d.unlinkedTags?.length ?? 0) > 0 && d.campaigns.length > 0 && (
            <UnlinkedTags tags={d.unlinkedTags!} campaigns={d.campaigns} canLink={can("finance.transact")} onLinked={refresh} />
          )}
          {d.campaigns.length === 0 ? (
            <EmptyState icon={Megaphone} title="No campaigns yet" description="Add a campaign with its budget — or connect Meta and they come in by themselves." />
          ) : (
            <Card className="overflow-hidden p-0">
              <Table>
                <TableHead>
                  <tr>
                    <TableHeaderCell>Campaign</TableHeaderCell>
                    <TableHeaderCell align="right">Spend</TableHeaderCell>
                    <TableHeaderCell align="right">Orders</TableHeaderCell>
                    <TableHeaderCell align="right">Delivered</TableHeaderCell>
                    <TableHeaderCell align="right">Cost / order</TableHeaderCell>
                    <TableHeaderCell align="right">Cost / delivered</TableHeaderCell>
                    <TableHeaderCell align="right">Sales ÷ spend</TableHeaderCell>
                    <TableHeaderCell />
                  </tr>
                </TableHead>
                <tbody>
                  {d.campaigns.map((c) => (
                    <TableRow key={c.id} data-testid="campaign-row">
                      <TableCell>
                        <span className="block font-medium text-fg">{c.name} {!c.isActive && <Badge><UiText>paused</UiText></Badge>} {c.archivedAt && <Badge variant="outline"><UiText>archived</UiText></Badge>}</span>
                        <span className="block text-xs text-fg-muted">
                          <UiText>{c.adAccount.name} · {formatBookDate(c.startDate)}{c.endDate ? ` → ${formatBookDate(c.endDate)}` : ""}
                          {c.budgetType ? ` · ${c.budgetType === "DAILY" ? `${formatPrice(c.budget!)} a day` : `${formatPrice(c.budget!)} in all`}` : ""}</UiText>
                        </span>
                      </TableCell>
                      <TableCell align="right" className="tabular-nums">
                        {formatPrice(c.spend)}
                        {c.plannedSpend > 0 && <span className="block text-xs text-fg-muted"><UiText>{formatPrice(c.plannedSpend)} from budget</UiText></span>}
                        {c.foreignSpend?.map((f) => <span key={f.currency} className="block text-xs text-fg-muted">{f.currency} {f.amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>)}
                      </TableCell>
                      <TableCell align="right" className="tabular-nums">{c.orders}</TableCell>
                      <TableCell align="right" className="tabular-nums">{c.delivered}</TableCell>
                      <TableCell align="right" className="tabular-nums">{c.costPerOrder === null ? "—" : formatPrice(c.costPerOrder)}</TableCell>
                      <TableCell align="right" className="tabular-nums">{c.costPerDelivered == null ? "—" : formatPrice(c.costPerDelivered)}</TableCell>
                      <TableCell align="right" className="tabular-nums">{c.roas === null ? "—" : `${c.roas}×`}</TableCell>
                      <TableCell align="right">
                        {can("finance.transact") && (
                          <span className="flex flex-wrap justify-end gap-1">
                            <Button size="sm" variant="outline" onClick={() => setSpendFor(c)}>Add spend</Button>
                            <Button size="sm" variant="ghost" aria-label={`Edit ${c.name}`} onClick={() => setEditing(c)}><Pencil className="h-4 w-4" /></Button>
                            <Button size="sm" variant="ghost" aria-label={c.archivedAt ? `Bring back ${c.name}` : `Archive ${c.name}`} title={c.archivedAt ? "Bring back" : "Archive — out of the month-end ad check"} loading={archive.isPending && archive.variables?.id === c.id} onClick={() => archive.mutate(c)}>
                              {c.archivedAt ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
                            </Button>
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </tbody>
              </Table>
            </Card>
          )}
          <p className="text-xs text-fg-muted"><UiText>Orders count when the shopper arrived through the campaign (utm_campaign = its id or name) or landed on its page. Profit after ads, by day and per order, is in <Link href="/admin/finance/profit" className="text-accent hover:underline"><UiText>Profit</UiText></Link>.</UiText></p>
        </>
      )}
      {editing && <CampaignModal campaign={editing === "new" ? null : editing} adAccounts={adAccounts} onClose={() => setEditing(null)} onDone={() => { setEditing(null); refresh(); }} />}
      {spendFor && <SpendModal campaign={spendFor} defaultRate={settings.data?.defaultUsdRate ?? null} onClose={() => setSpendFor(null)} onDone={() => { setSpendFor(null); refresh(); }} />}
      {zeroFor && <ConfirmZeroModal gap={zeroFor} onClose={() => setZeroFor(null)} onDone={() => { setZeroFor(null); refresh(); }} />}
      {importing && <CsvModal adAccounts={adAccounts} defaultRate={settings.data?.defaultUsdRate ?? null} onClose={() => setImporting(false)} onDone={() => { setImporting(false); refresh(); }} />}
    </ListPage>
  );
}

/** Confirms zero spend for a campaign's missing days: one decision, the days listed, a reason the books keep (Q-E). */
function ConfirmZeroModal({ gap, onClose, onDone }: { gap: { campaignId: string; name: string; missing: string[] }; onClose: () => void; onDone: () => void }) {
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(gap.missing));
  const [reason, setReason] = useState("");
  const save = useMutation({
    mutationFn: () => booksApi.confirmZeroSpend(gap.campaignId, { dates: [...chosen].sort(), reason: reason.trim() }),
    onSuccess: (r) => { toast.success(`${countLabel(r.confirmed.length, "day")} confirmed as no spend`); onDone(); },
    onError: (e) => toast.error(getErrorMessage(e, "The days couldn't be confirmed")),
  });
  const valid = chosen.size > 0 && reason.trim().length >= 3;
  return (
    <Modal open onClose={onClose} title={`No spend for ${gap.name}`} description="Only for days the campaign really spent nothing. A day with spend must have its figure entered instead." widthClassName="max-w-md"
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={!valid} loading={save.isPending} onClick={() => save.mutate()} data-testid="confirm-zero-save">Confirm {countLabel(chosen.size, "day")}</Button></>}>
      <div className="space-y-4">
        <fieldset>
          <legend className="text-sm font-medium text-fg"><UiText>Days</UiText></legend>
          <ul className="mt-2 grid max-h-56 grid-cols-2 gap-x-4 gap-y-1 overflow-auto sm:grid-cols-3">
            {gap.missing.map((d) => (
              <li key={d}>
                <label className="flex min-h-9 items-center gap-2 text-sm text-fg">
                  <Checkbox checked={chosen.has(d)} onChange={(e) => setChosen((s) => { const n = new Set(s); if (e.target.checked) n.add(d); else n.delete(d); return n; })} />
                  {formatBookDate(d)}
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
        <Field htmlFor="zero-reason" label="Why there was no spend" required hint="Kept with each day in the books' history">
          <Textarea id="zero-reason" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Campaign was paused / out of budget" />
        </Field>
      </div>
    </Modal>
  );
}

function CampaignModal({ campaign, adAccounts, onClose, onDone }: { campaign: AdCampaign | null; adAccounts: financeApi.FinancialAccount[]; onClose: () => void; onDone: () => void }) {
  const [accountId, setAccountId] = useState(campaign?.adAccount.id ?? adAccounts[0]?.id ?? "");
  const [name, setName] = useState(campaign?.name ?? "");
  const [start, setStart] = useState(campaign?.startDate ?? today());
  const [end, setEnd] = useState(campaign?.endDate ?? "");
  const [budgetType, setBudgetType] = useState<"" | "DAILY" | "LIFETIME">(campaign?.budgetType ?? "DAILY");
  const [budget, setBudget] = useState(campaign?.budget ? String(campaign.budget) : "");
  const [externalId, setExternalId] = useState(campaign?.externalId ?? "");
  const [landing, setLanding] = useState(campaign?.landingPath ?? "");
  const [active, setActive] = useState(campaign?.isActive ?? true);
  const [budgetFrom, setBudgetFrom] = useState(today());
  const budgetChanged = Boolean(campaign) && ((budgetType || null) !== campaign!.budgetType || (budgetType ? Number(budget) : null) !== campaign!.budget);
  const body = {
    name: name.trim(), startDate: start, endDate: end || null, budgetType: budgetType || null, budget: budgetType ? Number(budget) : null,
    externalId: externalId.trim() || null, landingPath: landing.trim() || null, isActive: active, ...(budgetChanged ? { budgetFrom } : {}),
  };
  const valid = Boolean(name.trim() && start && (campaign || accountId)) && (!budgetType || Number(budget) > 0) && (budgetType !== "LIFETIME" || Boolean(end)) && (!end || end >= start);
  const save = useMutation({
    mutationFn: () => (campaign ? booksApi.updateCampaign(campaign.id, body) : booksApi.createCampaign({ ...body, financialAccountId: accountId })),
    onSuccess: (c) => { toast.success(`${c.name} saved`); onDone(); },
    onError: (e) => toast.error(getErrorMessage(e, "The campaign couldn't be saved")),
  });
  return (
    <Modal open onClose={onClose} title={campaign ? `Edit ${campaign.name}` : "New campaign"} description="Its budget books spend for each day until the real figure is known." widthClassName="max-w-lg"
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={!valid} loading={save.isPending} onClick={() => save.mutate()} data-testid="save-campaign">Save</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        {!campaign && (
          <Field htmlFor="cp-acc" label="Ad account" required className="sm:col-span-2">
            <Select id="cp-acc" value={accountId} onChange={(e) => setAccountId(e.target.value)}>{adAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select>
          </Field>
        )}
        <Field htmlFor="cp-name" label="Name" required className="sm:col-span-2"><Input id="cp-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={160} placeholder="Cap launch — Dhaka" /></Field>
        <Field htmlFor="cp-start" label="Starts" required><Input id="cp-start" type="date" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
        <Field htmlFor="cp-end" label="Ends" hint={budgetType === "LIFETIME" ? "Needed to spread a total budget" : "Leave empty while it runs"}><Input id="cp-end" type="date" value={end} onChange={(e) => setEnd(e.target.value)} /></Field>
        <Field htmlFor="cp-btype" label="Budget">
          <Select id="cp-btype" value={budgetType} onChange={(e) => setBudgetType(e.target.value as "" | "DAILY" | "LIFETIME")}>
            <option value="DAILY"><UiText>Per day</UiText></option>
            <option value="LIFETIME"><UiText>Total for the campaign</UiText></option>
            <option value=""><UiText>None (only actual spend)</UiText></option>
          </Select>
        </Field>
        {budgetType && <Field htmlFor="cp-budget" label={budgetType === "DAILY" ? "Amount a day" : "Total amount"} required><Input id="cp-budget" inputMode="decimal" value={budget} onChange={(e) => setBudget(e.target.value)} /></Field>}
        {budgetChanged && (
          <Field htmlFor="cp-bfrom" label="New budget from" hint="Days before keep the old budget" className="sm:col-span-2">
            <Input id="cp-bfrom" type="date" value={budgetFrom} min={start} max={today()} onChange={(e) => setBudgetFrom(e.target.value)} />
          </Field>
        )}
        {campaign?.budgetHistory && campaign.budgetHistory.length > 1 && (
          <div className="sm:col-span-2 text-xs text-fg-muted">
            <p className="font-medium text-fg"><UiText>Budget history</UiText></p>
            <ul className="mt-1 space-y-0.5">{campaign.budgetHistory.map((b) => <li key={b.from} className="tabular-nums"><UiText>From {formatBookDate(b.from)}: {b.budget === null ? "no budget" : `${formatPrice(b.budget)}${b.budgetType === "DAILY" ? " a day" : " in all"}`}</UiText></li>)}</ul>
          </div>
        )}
        <Field htmlFor="cp-ext" label="Meta campaign id" hint="Links Meta's spend and utm_campaign to it"><Input id="cp-ext" value={externalId} onChange={(e) => setExternalId(e.target.value)} maxLength={64} /></Field>
        <Field htmlFor="cp-landing" label="Landing page" hint="e.g. /lp/cap — orders that land there count for it"><Input id="cp-landing" value={landing} onChange={(e) => setLanding(e.target.value)} maxLength={200} /></Field>
        {campaign && (
          <Field htmlFor="cp-active" label="Status" hint="A paused campaign books no more budget">
            <Select id="cp-active" value={active ? "1" : "0"} onChange={(e) => setActive(e.target.value === "1")}><option value="1"><UiText>Running</UiText></option><option value="0"><UiText>Paused / ended</UiText></option></Select>
          </Field>
        )}
      </div>
    </Modal>
  );
}

function SpendModal({ campaign, defaultRate, onClose, onDone }: { campaign: AdCampaign; defaultRate: number | null; onClose: () => void; onDone: () => void }) {
  const [date, setDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return d.toLocaleDateString("en-CA");
  });
  const [mode, setMode] = useState<"DAY" | "PERIOD">("DAY");
  const [from, setFrom] = useState(campaign.startDate);
  const [to, setTo] = useState(today());
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState<"LOCAL" | "USD">("USD");
  const [rate, setRate] = useState("");
  const [charged, setCharged] = useState("");
  const usd = currency === "USD";
  const period = mode === "PERIOD";
  const effectiveRate = rate ? Number(rate) : defaultRate;
  const valid = amount !== "" && Number(amount) >= 0 && (!usd || charged !== "" || (effectiveRate ?? 0) > 0) && (!period || (from !== "" && to !== "" && from <= to));
  const money = usd ? { originalAmount: Number(amount), currency: "USD", fxRate: rate ? Number(rate) : null, amount: charged ? Number(charged) : null } : { amount: Number(amount) };
  const save = useMutation({
    mutationFn: async () => {
      if (!period) {
        await booksApi.recordDaySpend(campaign.id, { date, ...money });
        return "Spend saved — it replaces the budget for that day";
      }
      const r = await booksApi.recordPeriodSpend(campaign.id, { from, to, ...money });
      return `${formatPrice(r.shared)} shared over ${countLabel(r.sharedDays, "day")}${r.ownDays ? `; ${countLabel(r.ownDays, "day")} kept their own figure` : ""}`;
    },
    onSuccess: (message) => { toast.success(message); onDone(); },
    onError: (e) => toast.error(getErrorMessage(e, "The spend couldn't be saved")),
  });
  return (
    <Modal open onClose={onClose} title={`What ${campaign.name} spent`}
      description={period ? "A total from Ads Manager or the card statement. Days that already have their own figure keep it; the rest is shared evenly over the other days." : "From Ads Manager, for one day. It replaces that day's budget in the books."}
      widthClassName="max-w-sm"
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={!valid} loading={save.isPending} onClick={() => save.mutate()} data-testid="save-day-spend">Save</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field htmlFor="sp-mode" label="For" className="sm:col-span-2">
          <Select id="sp-mode" value={mode} onChange={(e) => setMode(e.target.value as "DAY" | "PERIOD")}><option value="DAY"><UiText>One day</UiText></option><option value="PERIOD"><UiText>A period (total)</UiText></option></Select>
        </Field>
        {period ? (
          <>
            <Field htmlFor="sp-from" label="From"><Input id="sp-from" type="date" value={from} min={campaign.startDate} max={to || today()} onChange={(e) => setFrom(e.target.value)} /></Field>
            <Field htmlFor="sp-to" label="To"><Input id="sp-to" type="date" value={to} min={from} max={campaign.endDate && campaign.endDate < today() ? campaign.endDate : today()} onChange={(e) => setTo(e.target.value)} /></Field>
          </>
        ) : (
          <Field htmlFor="sp-date" label="Day"><Input id="sp-date" type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} /></Field>
        )}
        <Field htmlFor="sp-cur" label="Currency" className={period ? "sm:col-span-2" : undefined}>
          <Select id="sp-cur" value={currency} onChange={(e) => setCurrency(e.target.value as "LOCAL" | "USD")}><option value="USD"><UiText>USD (as Ads Manager shows)</UiText></option><option value="LOCAL"><UiText>Taka</UiText></option></Select>
        </Field>
        <Field htmlFor="sp-amount" label={period ? (usd ? "Total spent (USD)" : "Total spent (taka)") : usd ? "Spent (USD)" : "Spent (taka)"} required className="sm:col-span-2"><Input id="sp-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus /></Field>
        {usd && (
          <>
            <Field htmlFor="sp-rate" label="Taka per USD" hint={defaultRate ? `Empty = default ${defaultRate} (marked an estimate)` : "Or set a default in Owner's summary › Settings"}>
              <Input id="sp-rate" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} placeholder={defaultRate ? String(defaultRate) : ""} />
            </Field>
            <Field htmlFor="sp-charged" label="Taka charged on the card" hint="From the statement — exact, wins over the rate">
              <Input id="sp-charged" inputMode="decimal" value={charged} onChange={(e) => setCharged(e.target.value)} />
            </Field>
            {amount !== "" && !charged && (effectiveRate ?? 0) > 0 && <p className="text-xs text-fg-muted sm:col-span-2"><UiText>≈ {formatPrice(Math.round(Number(amount) * effectiveRate! * 100) / 100)} in the books{rate ? "" : " (estimate at the default rate)"}</UiText></p>}
          </>
        )}
      </div>
    </Modal>
  );
}

function CsvModal({ adAccounts, defaultRate, onClose, onDone }: { adAccounts: financeApi.FinancialAccount[]; defaultRate: number | null; onClose: () => void; onDone: () => void }) {
  const [accountId, setAccountId] = useState(adAccounts[0]?.id ?? "");
  const [csv, setCsv] = useState("");
  const [fileName, setFileName] = useState("");
  const [rate, setRate] = useState("");
  const body = { financialAccountId: accountId, csv, currency: "USD", fxRate: rate ? Number(rate) : null };
  const preview = useMutation({ mutationFn: () => booksApi.importAdCsv({ ...body, commit: false }), onError: (e) => toast.error(getErrorMessage(e, "The file couldn't be read")) });
  const commit = useMutation({
    mutationFn: () => booksApi.importAdCsv({ ...body, commit: true }),
    onSuccess: (r) => { toast.success(`Imported: ${countLabel(r.new, "new day")}, ${r.replace} replaced, ${r.same} unchanged`); onDone(); },
    onError: (e) => toast.error(getErrorMessage(e, "Nothing was imported")),
  });
  const p = preview.data;
  const reset = () => preview.reset();
  return (
    <Modal open onClose={onClose} title="Import ad spend (CSV)" description="Export from Ads Manager with Day, Campaign name, Campaign ID and Amount spent. Check the preview, then import — all rows or none." widthClassName="max-w-2xl"
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button>{p ? <Button disabled={p.errors.length > 0 || p.rows === 0} loading={commit.isPending} onClick={() => commit.mutate()} data-testid="commit-ad-csv">Import {countLabel(p.rows, "row")}</Button> : <Button disabled={!accountId || !csv} loading={preview.isPending} onClick={() => preview.mutate()} data-testid="preview-ad-csv">Preview</Button>}</>}>
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field htmlFor="csv-acc" label="Ad account" required>
            <Select id="csv-acc" value={accountId} onChange={(e) => { setAccountId(e.target.value); reset(); }}>{adAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select>
          </Field>
          <Field htmlFor="csv-rate" label="Taka per USD" hint={defaultRate ? `Empty = default ${defaultRate} (marked an estimate)` : "Needed for USD amounts"}>
            <Input id="csv-rate" inputMode="decimal" value={rate} onChange={(e) => { setRate(e.target.value); reset(); }} placeholder={defaultRate ? String(defaultRate) : ""} />
          </Field>
          <Field htmlFor="csv-file" label="File" className="sm:col-span-2" hint={fileName || "A .csv file"}>
            <Input id="csv-file" type="file" accept=".csv,text/csv" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; setFileName(f.name); setCsv(await f.text()); reset(); }} />
          </Field>
        </div>
        {p && (
          <div className="space-y-3" data-testid="ad-csv-preview">
            <p className="text-sm text-fg">
              {countLabel(p.rows, "row")} · <span className="tabular-nums">{formatPrice(p.total)}</span> · {p.new} new · {p.replace} replace · {p.same} unchanged
              {p.newCampaigns.length > 0 && <> <UiText>· new {p.newCampaigns.length === 1 ? "campaign" : "campaigns"}: {p.newCampaigns.join(", ")}</UiText></>}
              {p.estimated > 0 && <> <UiText>· {p.estimated} at the default rate (estimate)</UiText></>}
            </p>
            {p.errors.length > 0 && (
              <Alert variant="danger" title={`${countLabel(p.errors.length, "line")} can't be read — fix the file, nothing is imported until then`}>
                <ul className="list-disc pl-5">{p.errors.slice(0, 8).map((e) => <li key={e.line}><UiText>Line {e.line}: {e.error}</UiText></li>)}</ul>
              </Alert>
            )}
            <div className="ui-inset max-h-64 overflow-auto">
              <Table>
                <TableHead><tr><TableHeaderCell>Day</TableHeaderCell><TableHeaderCell>Campaign</TableHeaderCell><TableHeaderCell align="right">Spend</TableHeaderCell><TableHeaderCell align="right">Taka</TableHeaderCell><TableHeaderCell /></tr></TableHead>
                <tbody>
                  {p.lines.map((l) => (
                    <TableRow key={l.line}>
                      <TableCell className="whitespace-nowrap">{formatBookDate(l.date)}</TableCell>
                      <TableCell>{l.campaign}</TableCell>
                      <TableCell align="right" className="tabular-nums">{l.currency} {l.spend.toFixed(2)}</TableCell>
                      <TableCell align="right" className="tabular-nums">{formatPrice(l.amount)}{l.previous !== null && l.action === "REPLACE" && <span className="block text-xs text-fg-muted"><UiText>was {formatPrice(l.previous)}</UiText></span>}</TableCell>
                      <TableCell><Badge variant={l.action === "NEW" ? "success" : l.action === "REPLACE" ? "warning" : "neutral"}><UiText>{l.action === "NEW" ? "new" : l.action === "REPLACE" ? "replace" : "same"}</UiText></Badge></TableCell>
                    </TableRow>
                  ))}
                </tbody>
              </Table>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
