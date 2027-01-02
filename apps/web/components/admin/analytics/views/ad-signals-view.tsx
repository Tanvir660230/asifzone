"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Info } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorState } from "@/components/ui/empty-state";
import { Table, TableCell, TableContainer, TableHead, TableHeaderCell, TableRow } from "@/components/ui/table";
import { useBiDateRange } from "@/components/admin/bi-date-range-context";
import * as analyticsApi from "@/lib/api/admin-analytics";
import type { AdSignalsReport, SignalPlatform } from "@/lib/api/admin-analytics";
import { formatPrice } from "@/lib/format";
import { cn } from "@/lib/utils";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { adSignalReason } from "@/lib/admin/sentence-words";

const NAME: Record<SignalPlatform, string> = { META: "Meta", TIKTOK: "TikTok", GOOGLE: "Google Ads" };
const n = (v: number) => Math.round(v).toLocaleString("en-US");
const pct = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : "—");
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

const MODE: Record<AdSignalsReport["platforms"][number]["mode"], { label: string; variant: "success" | "warning" | "info" | "neutral" }> = {
  live: { label: "Live", variant: "success" },
  test: { label: "Test mode", variant: "warning" },
  validate: { label: "Checking only", variant: "info" },
  off: { label: "Not connected", variant: "neutral" },
};

function PlatformCard({ p }: { p: AdSignalsReport["platforms"][number] }) {
  const mode = MODE[p.mode];
  const total = p.sent + p.test + p.skipped + p.failed;
  return (
    <Card className="p-3.5 sm:p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm font-medium text-fg">{NAME[p.platform]}</p>
        <Badge variant={mode.variant} dot>
          <UiText>{mode.label}</UiText>
        </Badge>
      </div>
      {p.connected || total > 0 ? (
        <>
          <p className="pt-2 text-xl font-semibold leading-tight tracking-tight tabular-nums text-fg sm:text-2xl">{n(p.sent)}</p>
          <p className="text-xs text-fg-muted"><UiText>delivered orders reported</UiText>{p.valueSent > 0 ? ` · ${formatPrice(Math.round(p.valueSent))}` : ""}</p>
          <dl className="mt-3 flex gap-4 text-xs">
            {p.test > 0 && (
              <div>
                <dt className="text-fg-muted"><UiText>Test sends</UiText></dt>
                <dd className="font-medium tabular-nums text-fg">{n(p.test)}</dd>
              </div>
            )}
            <div>
              <dt className="text-fg-muted"><UiText>Skipped</UiText></dt>
              <dd className="font-medium tabular-nums text-fg">{n(p.skipped)}</dd>
            </div>
            <div>
              <dt className="text-fg-muted"><UiText>Failed</UiText></dt>
              <dd className={cn("font-medium tabular-nums", p.failed > 0 ? "text-danger-fg" : "text-fg")}>{n(p.failed)}</dd>
            </div>
          </dl>
        </>
      ) : (
        <p className="pt-2 text-xs text-fg-muted"><UiText>Delivered orders aren&apos;t reported here until it&apos;s connected.</UiText></p>
      )}
      <p className="mt-3 border-t border-line pt-2 text-xs text-fg-muted">{p.apiVersion}</p>
    </Card>
  );
}

/** Chat orders (Messenger / WhatsApp) reported to Meta as a Purchase when they're confirmed on the call. */
function ChatPurchasesCard({ c }: { c: AdSignalsReport["chatPurchases"] }) {
  const connected = c.messenger || c.whatsapp;
  const channels = [c.messenger && "Messenger", c.whatsapp && "WhatsApp"].filter(Boolean).join(" + ");
  return (
    <Card className="p-3.5 sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-medium text-fg"><UiText>Chat orders → Meta</UiText></p>
          <p className="text-xs text-fg-muted"><UiText>Confirmed orders from Messenger and WhatsApp, sent as a Purchase so chat ads learn what sells.</UiText></p>
        </div>
        <Badge variant={connected ? "success" : "neutral"} dot>
          <UiText>{connected ? channels : "Not connected"}</UiText>
        </Badge>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:grid-cols-4">
        <div>
          <dt className="text-fg-muted"><UiText>Purchases sent</UiText></dt>
          <dd className="text-base font-semibold tabular-nums text-fg">
            {n(c.sent)}
            {c.valueSent > 0 && <span className="ml-1 text-xs font-normal text-fg-muted">{formatPrice(Math.round(c.valueSent))}</span>}
          </dd>
        </div>
        <div>
          <dt className="text-fg-muted"><UiText>Chats from ads</UiText></dt>
          <dd className="text-base font-semibold tabular-nums text-fg">{n(c.adChats)}</dd>
        </div>
        <div>
          <dt className="text-fg-muted"><UiText>Skipped</UiText></dt>
          <dd className="text-base font-semibold tabular-nums text-fg">{n(c.skipped)}</dd>
        </div>
        <div>
          <dt className="text-fg-muted"><UiText>Failed</UiText></dt>
          <dd className={cn("text-base font-semibold tabular-nums", c.failed > 0 ? "text-danger-fg" : "text-fg")}>{n(c.failed)}</dd>
        </div>
      </dl>
      {!connected && (
        <p className="mt-3 border-t border-line pt-2 text-xs text-fg-muted">
          <UiText>Needs the Facebook Page or WhatsApp connected in{" "}
          <Link href="/admin/settings?pane=integrations" className="font-medium text-fg underline underline-offset-2">
            <UiText>Settings › Integrations</UiText>
          </Link>
          , with a token that has page_events / whatsapp_business_manage_events.</UiText>
        </p>
      )}
    </Card>
  );
}

function CoverageRow({ label, part, whole, note }: { label: string; part: number; whole: number; note: string }) {
  const share = whole > 0 ? part / whole : 0;
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="font-medium text-fg"><UiText>{label}</UiText></span>
        <span className="tabular-nums text-fg">
          {pct(part, whole)} <span className="text-xs text-fg-muted">({n(part)})</span>
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-accent/[0.06]" aria-hidden="true">
        <div className="h-full rounded-full bg-accent" style={{ width: `${Math.round(share * 100)}%` }} />
      </div>
      <p className="text-xs text-fg-muted"><UiText>{note}</UiText></p>
    </div>
  );
}

/** Whether the store is telling Meta, TikTok and Google which orders were really delivered, and how many orders they can
 * match to an ad. Reads the store's own log; nothing here is personal data. */
export default function AdSignalsView() {
  const t = useUiWords();
  const { range } = useBiDateRange();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["ad-signals", range.from.toISOString(), range.to.toISOString()],
    queryFn: () => analyticsApi.getAdSignals(range.from, range.to),
  });

  if (isError) return <ErrorState description="Ad signal figures didn't load." onRetry={() => void refetch()} />;
  if (isLoading || !data) {
    return (
      <div className="space-y-4" aria-busy="true" aria-label={t("Loading")}>
        <div className="grid gap-3 sm:grid-cols-3 sm:gap-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-40 animate-pulse rounded-xl bg-accent/[0.04]" />
          ))}
        </div>
        <div className="h-64 animate-pulse rounded-xl bg-accent/[0.04]" />
      </div>
    );
  }

  const c = data.coverage;
  const noneConnected = data.platforms.every((p) => !p.connected);
  return (
    <div className="space-y-6 max-sm:space-y-4">
      {noneConnected && (
        <div className="flex items-start gap-3 rounded-xl border border-info-100 bg-info-soft/60 p-3.5 text-sm text-info-fg">
          <Info size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <p>
            <UiText>No ad platform is connected for server reports yet. Connect Meta, TikTok or Google Ads delivered orders in{" "}
            <Link href="/admin/settings?pane=integrations" className="font-medium underline underline-offset-2">
              <UiText>Settings › Integrations</UiText>
            </Link>{" "}
            and every delivered website order is reported to it, so ads learn from parcels that were accepted, not just orders placed.</UiText>
          </p>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-3 sm:gap-4">
        {data.platforms.map((p) => (
          <PlatformCard key={p.platform} p={p} />
        ))}
      </div>

      <ChatPurchasesCard c={data.chatPurchases} />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] max-sm:gap-4">
        <Card>
          <CardHeader>
            <CardTitle><UiText>Match coverage</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            {c.websiteOrders === 0 ? (
              <p className="py-6 text-center text-sm text-fg-muted max-sm:py-5"><UiText>No website orders with ad details in this period.</UiText></p>
            ) : (
              <div className="space-y-4">
                <p className="text-sm text-fg-muted"><UiText>Of {n(c.websiteOrders)} website orders placed in this period, how many an ad platform can tie to its ad.</UiText></p>
                <CoverageRow
                  label="Allowed ad tracking"
                  part={c.consent}
                  whole={c.websiteOrders}
                  note="Only these orders are ever reported to an ad platform. The rest declined or never answered the banner."
                />
                <CoverageRow label="Meta ad click" part={c.metaClick} whole={c.websiteOrders} note="Came from a Facebook or Instagram ad (fbclid)." />
                <CoverageRow label="Meta browser id" part={c.metaBrowser} whole={c.websiteOrders} note="Meta can match the shopper even without a click." />
                <CoverageRow label="TikTok ad click" part={c.tiktokClick} whole={c.websiteOrders} note="Came from a TikTok ad (ttclid)." />
                <CoverageRow label="Google ad click" part={c.googleClick} whole={c.websiteOrders} note="Came from a Google ad (gclid, gbraid or wbraid)." />
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle><UiText>Latest problems</UiText></CardTitle>
          </CardHeader>
          <CardContent>
            {data.recentIssues.length === 0 ? (
              <p className="py-6 text-center text-sm text-fg-muted max-sm:py-5"><UiText>Nothing skipped or failed in this period.</UiText></p>
            ) : (
              <TableContainer>
                <Table>
                  <caption className="sr-only"><UiText>Reports that were skipped or failed, newest first</UiText></caption>
                  <TableHead>
                    <tr>
                      <TableHeaderCell>Order</TableHeaderCell>
                      <TableHeaderCell>Platform</TableHeaderCell>
                      <TableHeaderCell>Why</TableHeaderCell>
                      <TableHeaderCell align="right">When</TableHeaderCell>
                    </tr>
                  </TableHead>
                  <tbody>
                    {data.recentIssues.map((i) => (
                      <TableRow key={`${i.orderId}-${i.platform}-${i.kind}`}>
                        <TableCell className="whitespace-nowrap font-medium">
                          <Link href={`/admin/orders/${i.orderId}`} className="text-fg underline-offset-2 hover:underline">
                            {i.orderNumber}
                          </Link>
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          <Badge variant={i.status === "FAILED" ? "danger" : "neutral"}>
                            <UiText>{NAME[i.platform]}
                            {i.kind === "PURCHASE" ? " · chat" : ""}</UiText>
                          </Badge>
                        </TableCell>
                        <TableCell className="text-fg-muted">{adSignalReason(t, i.reason || (i.status === "FAILED" ? "Failed" : "Skipped"))}</TableCell>
                        <TableCell align="right" className="whitespace-nowrap text-fg-muted">
                          {when(i.at)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </tbody>
                </Table>
              </TableContainer>
            )}
            <p className="mt-3 text-xs text-fg-muted">
              <UiText>A failed report is retried automatically, and each order is reported once per platform. Test sends don&apos;t count as reported: the
              real send still happens when the store goes live.</UiText>
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
