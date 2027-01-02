"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { History, Phone, PhoneOff } from "lucide-react";
import { dialableNumber } from "@clothing-brand/shared";
import { Button } from "@/components/ui/button";
import { useSoftphone } from "@/components/admin/softphone/softphone-provider";
import { PHONE_CALL_RESULTS, PHONE_CALL_RESULT_LABELS, type PhoneCallResult } from "@clothing-brand/shared";
import { ListPage } from "@/components/admin/patterns/list-page";
import { ListDetail } from "@/components/ui/list-detail";
import { EmptyState } from "@/components/ui/empty-state";
import { SearchInput } from "@/components/ui/search-input";
import { Select } from "@/components/ui/select";
import { SegmentedControl } from "@/components/ui/tabs";
import { useCapabilities } from "@/hooks/use-capability";
import { useCurrentAdmin } from "@/hooks/use-current-admin";
import { useMediaQuery } from "@/hooks/use-media-query";
import { callsLiveKey, getCallsLive, type CallLogFilters } from "@/lib/api/phone-calls";
import { CallsLiveStrip } from "@/components/admin/softphone/calls-live-strip";
import { AutoCallsStrip } from "./auto-calls-strip";
import { LineBalanceNote } from "./line-balance-note";
import { callbackReportKey, waitText } from "@/components/admin/analytics/callback-report-card";
import { getCallbackReport } from "@/lib/api/phone-calls";
import { CallbackList } from "./callback-list";
import { CallLogList } from "./call-log-list";
import { CustomerPane } from "./customer-pane";
import { ParcelCheckList } from "./parcel-check-list";
import { storeDayStartIso, type SelectedNumber } from "./call-format";
import { cn } from "@/lib/utils";
import { UiText } from "@/components/ui/ui-text";

type Tab = "callback" | "parcels" | "today" | "all" | "mine";
const TABS: readonly Tab[] = ["callback", "parcels", "today", "all", "mine"];
/** Results worth filtering by (RINGING is a call in progress, ELSEWHERE never shows). */
const RESULTS = PHONE_CALL_RESULTS.filter((r) => r !== "RINGING" && r !== "ELSEWHERE");

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

/**
 * The Calls page (2026-12-09 plan): the call-back queue and every browser call in one place, with a number's whole
 * history beside the list (on a tablet once a call is picked; in a drawer on a phone). The tab lives in the URL (`?tab=`) so the sidebar badge can open
 * the queue and a list can be shared.
 */
export function CallsCenter() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { can, ready } = useCapabilities();
  const me = useCurrentAdmin().data?.admin.id;
  const desktop = useMediaQuery("(min-width: 1024px)");

  const tab: Tab = TABS.includes(params.get("tab") as Tab) ? (params.get("tab") as Tab) : "callback";
  const [search, setSearch] = useState("");
  const [direction, setDirection] = useState<"" | "IN" | "OUT">("");
  const [result, setResult] = useState<"" | PhoneCallResult>("");
  const [selected, setSelected] = useState<SelectedNumber | null>(null);
  const softphone = useSoftphone();
  // A call notification opens this page with ?number= (modules/phone-calls/ring-alerts): show that caller at once.
  const linked = params.get("number");
  useEffect(() => {
    const phone = linked ? dialableNumber(linked) : null;
    if (phone) setSelected({ phone, name: null, orderId: null });
  }, [linked]);
  const q = useDebounced(search.trim(), 300);
  const live = useQuery({ queryKey: callsLiveKey, queryFn: getCallsLive, enabled: ready && can("orders.view"), refetchInterval: 15_000 });
  // The owner sees how fast call backs happen (the full report is in Analytics › Operations).
  const report = useQuery({ queryKey: callbackReportKey(7), queryFn: () => getCallbackReport(7), enabled: ready && can("audit.view") && tab === "callback", staleTime: 60_000 });

  const setTab = (next: Tab) => {
    const sp = new URLSearchParams(params.toString());
    if (next === "callback") sp.delete("tab");
    else sp.set("tab", next);
    const qs = sp.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const filters = useMemo<CallLogFilters>(
    () => ({
      direction: direction || undefined,
      result: result || undefined,
      q: q || undefined,
      admin: tab === "mine" ? "me" : undefined,
      // The store's day, fixed for the session's tab: the list polls, it doesn't need a moving start.
      from: tab === "today" ? storeDayStartIso() : undefined,
    }),
    [direction, result, q, tab],
  );

  if (ready && !can("orders.view")) {
    return (
      <ListPage title="Calls">
        <EmptyState icon={PhoneOff} title="Calls aren't on your account" description="Ask an owner to give you access to orders." />
      </ListPage>
    );
  }

  const waiting = live.data?.missedOpen ?? 0;
  const parcels = live.data?.parcelsToCheck ?? 0;
  const tabOptions = [
    { value: "callback" as const, label: waiting > 0 ? <><UiText>Call back</UiText> <span className="tabular-nums text-warning-fg">{waiting}</span></> : "Call back", testId: "calls-tab-callback" },
    { value: "parcels" as const, label: parcels > 0 ? <><UiText>Parcels</UiText> <span className="tabular-nums text-warning-fg">{parcels}</span></> : "Parcels", testId: "calls-tab-parcels" },
    { value: "today" as const, label: "Today", testId: "calls-tab-today" },
    { value: "all" as const, label: "All", testId: "calls-tab-all" },
    { value: "mine" as const, label: "Mine", testId: "calls-tab-mine" },
  ];

  const list =
    tab === "callback" ? (
      <CallbackList meId={me} selected={selected?.phone ?? null} onSelect={setSelected} />
    ) : tab === "parcels" ? (
      <ParcelCheckList selected={selected?.phone ?? null} onSelect={setSelected} />
    ) : (
      <CallLogList filters={filters} selected={selected?.phone ?? null} onSelect={setSelected} searching={Boolean(q || direction || result)} />
    );

  return (
    <ListPage
      title="Calls"
      titleInBar={!softphone}
      description="Who is waiting for a call back, parcels to ask about, and every call on the store line."
      action={
        softphone ? (
          <Button onClick={() => softphone.openDialPad()} data-testid="calls-dial">
            <Phone size={16} aria-hidden="true" /> Call someone
          </Button>
        ) : undefined
      }
      filters={
        <>
          <SegmentedControl aria-label="Which calls" options={tabOptions} value={tab} onChange={setTab} />
          {tab !== "callback" && tab !== "parcels" && (
            <>
              <SearchInput value={search} onChange={setSearch} placeholder="Number, name or order" aria-label="Search calls" wrapperClassName="min-w-0 flex-1 basis-56 sm:max-w-xs" />
              <Select aria-label="Direction" value={direction} onChange={(e) => setDirection(e.target.value as "" | "IN" | "OUT")} className="w-auto">
                <option value=""><UiText>In and out</UiText></option>
                <option value="IN"><UiText>Incoming</UiText></option>
                <option value="OUT"><UiText>Outgoing</UiText></option>
              </Select>
              <Select aria-label="Result" value={result} onChange={(e) => setResult(e.target.value as "" | PhoneCallResult)} className="w-auto">
                <option value=""><UiText>Any result</UiText></option>
                {RESULTS.map((r) => (
                  <option key={r} value={r}>
                    {PHONE_CALL_RESULT_LABELS[r]}
                  </option>
                ))}
              </Select>
            </>
          )}
        </>
      }
    >
      <div className="mb-4 space-y-2">
        <CallsLiveStrip />
        <AutoCallsStrip />
        <LineBalanceNote />
        {tab === "callback" && report.data && report.data.calledBack > 0 && (
          <p className="text-xs text-fg-muted" data-testid="callback-speed">
            <UiText>Last 7 days: called back in <span className="font-medium text-fg"><UiText>{waitText(report.data.medianWaitMinutes)}</UiText></span> typically,{" "}
            {Math.round((report.data.within30m / report.data.calledBack) * 100)}% within 30 min.</UiText>{" "}
            <Link href="/admin/analytics/operations?view=operations" className="font-medium text-accent hover:underline">
              <UiText>Full report</UiText>
            </Link>
          </p>
        )}
      </div>
      {desktop ? (
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] xl:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
        <div className="min-w-0">{list}</div>
          <aside
            aria-label="Customer"
            className={cn(
              "self-start lg:sticky lg:top-[calc(var(--density-chrome)+1rem)] lg:max-h-[calc(100dvh-var(--density-chrome)-2rem)] lg:overflow-y-auto",
              // Nothing picked: the same quiet empty box as the list beside it, not a raised card holding nothing.
              selected && "rounded-2xl bg-surface p-5 shadow-float ring-1 ring-accent/[0.04]",
            )}
          >
            {selected ? (
              <CustomerPane number={selected} />
            ) : (
              <EmptyState variant="bordered" icon={History} title="Pick a call" description="Their orders, earlier calls, notes and chats show here." />
            )}
          </aside>
      </div>
      ) : (
        <ListDetail openKey={selected?.phone ?? null} onClose={() => setSelected(null)} title={selected ? (selected.name ?? selected.phone) : ""} list={<div className="group-data-[split]/split:mt-3">{list}</div>}>
          {selected && (
            <div className="p-5">
              <CustomerPane number={selected} showHeader={false} />
            </div>
          )}
        </ListDetail>
      )}
    </ListPage>
  );
}
