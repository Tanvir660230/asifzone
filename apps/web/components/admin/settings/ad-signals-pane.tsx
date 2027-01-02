"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, Check, ShoppingBag, type LucideIcon } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { describeApiError } from "@/lib/api-client";
import * as settingsApi from "@/lib/api/settings";
import type { AdSignalsView, PurchaseTiming } from "@/lib/api/settings";
import { cn } from "@/lib/utils";
import { UiText, useUiWords } from "@/components/ui/ui-text";

const QUERY_KEY = ["settings-ad-signals"];

interface Choice {
  value: PurchaseTiming;
  icon: LucideIcon;
  title: string;
  line: string;
  good: string;
  cost: string;
}

const CHOICES: readonly Choice[] = [
  {
    value: "placed",
    icon: ShoppingBag,
    title: "As soon as it is placed",
    line: "The ad platforms hear about every order within seconds.",
    good: "More signals, sooner. Ads keep spending while orders wait for a call.",
    cost: "Orders that are cancelled later are counted too.",
  },
  {
    value: "confirmed",
    icon: BadgeCheck,
    title: "When it is confirmed",
    line: "The ad platforms hear about an order only after it is confirmed.",
    good: "Ads learn from orders that were really taken.",
    cost: "Fewer signals, and a late confirm reaches the ads late.",
  },
];

const STEPS = ["Order placed", "Confirmed", "Delivered"] as const;

function wait(minutes: number | null): string {
  if (minutes === null) return "—";
  if (minutes < 1) return "under a minute";
  if (minutes < 90) return `${minutes} min`;
  const hours = minutes / 60;
  return hours < 48 ? `${Math.round(hours)} hours` : `${Math.round(hours / 24)} days`;
}

/** Where the Purchase is sent on the order's way: a three-stop line with the sending stop filled. */
function Journey({ timing }: { timing: PurchaseTiming }) {
  const t = useUiWords();
  const sentAt = timing === "placed" ? 0 : 1;
  return (
    <ol className="mt-4 flex items-start" aria-label={`${t("Purchase is sent at:")} ${t(STEPS[sentAt]!)}`}>
      {STEPS.map((step, i) => (
        <li key={step} className="relative flex min-w-0 flex-1 flex-col items-center gap-1.5 text-center">
          {i > 0 && <span aria-hidden="true" className={cn("absolute right-1/2 top-[0.3125rem] h-px w-full", i <= sentAt ? "bg-accent/50" : "bg-line")} />}
          <span aria-hidden="true" className={cn("relative h-2.5 w-2.5 rounded-full ring-4 ring-surface", i === sentAt ? "bg-accent" : i < sentAt ? "bg-accent/50" : "bg-line-strong")} />
          <span className={cn("text-caption leading-tight", i === sentAt ? "font-medium text-fg" : "text-fg-subtle")}><UiText>{step}</UiText></span>
          <span className={cn("text-caption font-medium leading-none text-accent", i !== sentAt && "invisible")}><UiText>Purchase sent</UiText></span>
        </li>
      ))}
    </ol>
  );
}

function Figure({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-fg-muted"><UiText>{label}</UiText></dt>
      <dd className="mt-0.5 text-lg font-semibold tabular-nums tracking-tight text-fg">{value}</dd>
      {hint && <dd className="text-xs text-fg-subtle"><UiText>{hint}</UiText></dd>}
    </div>
  );
}

export function AdSignalsPane() {
  const t = useUiWords();
  const queryClient = useQueryClient();
  const q = useQuery({ queryKey: QUERY_KEY, queryFn: settingsApi.getAdSignals });
  const [picked, setPicked] = useState<PurchaseTiming | null>(null);

  const save = useMutation({
    mutationFn: (timing: PurchaseTiming) => settingsApi.updateIntegrations({ AD_PURCHASE_TIMING: timing }),
    onSuccess: (_view, timing) => {
      queryClient.setQueryData<AdSignalsView>(QUERY_KEY, (old) => (old ? { ...old, timing } : old));
      queryClient.invalidateQueries({ queryKey: ["settings-integrations"] });
      setPicked(null);
      toast.success(timing === "placed" ? "New orders now count as soon as they are placed" : "New orders now count when they are confirmed");
    },
    onError: (err) => toast.error(describeApiError(err, "That couldn't be saved")),
  });

  if (q.isLoading) {
    return (
      <div className="ui-settings-card space-y-4" aria-busy="true">
        <Skeleton className="h-5 w-64" />
        <div className="grid gap-3 md:grid-cols-2">
          <Skeleton className="h-56 w-full rounded-2xl" />
          <Skeleton className="h-56 w-full rounded-2xl" />
        </div>
        <Skeleton className="h-20 w-full rounded-xl" />
      </div>
    );
  }
  if (q.isError || !q.data) return <ErrorState title="Ads & tracking couldn't be loaded" onRetry={() => q.refetch()} variant="bordered" />;

  const { timing, sending, week } = q.data;
  const selected = picked ?? timing;
  const dirty = selected !== timing;
  const counts: Record<PurchaseTiming, number> = { placed: week.placed, confirmed: week.confirmed };
  const platforms = [sending.meta && "Meta", sending.tiktok && "TikTok"].filter(Boolean).join(" and ");

  return (
    <div className="space-y-5" data-testid="ad-signals-pane">
      {!sending.meta && !sending.tiktok && (
        <Alert variant="warning" title="No purchases are being sent yet" action={<Link href="/admin/settings?pane=integrations" className="text-sm font-medium underline underline-offset-4"><UiText>Integrations</UiText></Link>}>
          <UiText>Add the Meta Pixel&apos;s Conversions API token or the TikTok Events token first. This choice starts to matter once one is connected.</UiText>
        </Alert>
      )}

      <section className="ui-settings-card" aria-labelledby="ad-signals-title">
        <div className="ui-settings-card-head">
          <div>
            <h2 id="ad-signals-title" className="ui-settings-card-title"><UiText>When an order counts as a purchase</UiText></h2>
            <p className="ui-settings-card-desc">
              {platforms ? (
                <UiText>What {<>{platforms}</>} are told about a website order. Ads spend toward whatever is counted as a purchase.</UiText>
              ) : (
                <UiText>What the ad platforms are told about a website order. Ads spend toward whatever is counted as a purchase.</UiText>
              )}
            </p>
          </div>
        </div>

        <div role="radiogroup" aria-labelledby="ad-signals-title" className="grid gap-3 md:grid-cols-2">
          {CHOICES.map((c) => {
            const on = selected === c.value;
            const Icon = c.icon;
            return (
              <button
                key={c.value}
                type="button"
                role="radio"
                aria-checked={on}
                disabled={save.isPending}
                onClick={() => setPicked(c.value === timing ? null : c.value)}
                data-testid={`ad-timing-${c.value}`}
                className={cn(
                  "group flex flex-col rounded-2xl border p-4 text-left transition-[border-color,background-color,box-shadow] duration-fast ease-smooth focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 sm:p-5",
                  on ? "border-accent bg-accent/[0.04] shadow-sm" : "border-line-subtle bg-surface hover:border-line-strong",
                )}
              >
                <span className="flex w-full items-start gap-3">
                  <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors duration-fast", on ? "bg-accent/10 text-accent" : "bg-surface-muted text-fg-muted")}>
                    <Icon className="h-[1.125rem] w-[1.125rem]" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex min-h-6 flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-fg"><UiText>{c.title}</UiText></span>
                      {timing === c.value && <Badge variant="success" dot><UiText>In use</UiText></Badge>}
                    </span>
                    <span className="mt-0.5 block text-xs text-fg-muted">{c.line}</span>
                  </span>
                  <span aria-hidden="true" className={cn("mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors duration-fast", on ? "border-accent bg-accent text-white" : "border-line-strong bg-surface")}>
                    {on && <Check className="h-3 w-3" strokeWidth={3} />}
                  </span>
                </span>

                <span className="mt-4 flex items-baseline gap-2 border-t border-line-subtle pt-4">
                  <span className="text-2xl font-semibold tabular-nums tracking-tight text-fg">{counts[c.value]}</span>
                  <span className="text-xs text-fg-muted"><UiText>purchases the ads would have seen in the last {week.days} days</UiText></span>
                </span>

                <Journey timing={c.value} />

                <span className="mt-4 space-y-1.5 text-xs">
                  <span className="flex gap-2 text-fg"><span aria-hidden="true" className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-success-solid" />{c.good}</span>
                  <span className="flex gap-2 text-fg-muted"><span aria-hidden="true" className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-warning-solid" />{c.cost}</span>
                </span>
              </button>
            );
          })}
        </div>

        {dirty && (
          <div className="ui-settings-footer" role="status">
            <p className="flex min-w-0 flex-1 items-center gap-2 text-sm text-fg">
              <span className="ui-settings-dirty-dot" aria-hidden="true" />
              <UiText>Applies to orders placed after you save. Orders already placed stay as they were.</UiText>
            </p>
            <div className="flex gap-2">
              <Button type="button" variant="outline" size="sm" disabled={save.isPending} onClick={() => setPicked(null)}>Cancel</Button>
              <Button type="button" size="sm" loading={save.isPending} onClick={() => save.mutate(selected)} data-testid="ad-timing-save">Save</Button>
            </div>
          </div>
        )}
      </section>

      <section className="ui-settings-card" aria-labelledby="ad-signals-week">
        <div className="ui-settings-card-head">
          <div>
            <h2 id="ad-signals-week" className="ui-settings-card-title"><UiText>Your last {week.days} days</UiText></h2>
            <p className="ui-settings-card-desc"><UiText>Website orders only. Orders typed in by the team are reported through the chat they came from.</UiText></p>
          </div>
        </div>
        {week.placed === 0 ? (
          <p className="text-sm text-fg-muted"><UiText>No website orders in the last {week.days} days, so there is nothing to compare yet.</UiText></p>
        ) : (
          <dl className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3 lg:grid-cols-5">
            <Figure label="Placed" value={String(week.placed)} />
            <Figure label="Confirmed" value={String(week.confirmed)} hint={`${Math.round((week.confirmed / week.placed) * 100)}% of placed`} />
            <Figure label="Cancelled first" value={String(week.cancelled)} hint="never confirmed" />
            <Figure label="Still waiting" value={String(week.waiting)} />
            <Figure label="Wait for a confirm" value={t(wait(week.typicalWaitMinutes))} hint={week.slowWaitMinutes !== null ? `1 in 10 takes over ${wait(week.slowWaitMinutes)}` : undefined} />
          </dl>
        )}
      </section>
    </div>
  );
}
