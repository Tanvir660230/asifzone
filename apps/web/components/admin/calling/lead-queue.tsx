"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import dynamic from "next/dynamic";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, MessageCircle, Phone, PhoneOff, PartyPopper, ShoppingBag, SkipForward, UserX, X } from "lucide-react";
import {
  CHECKOUT_LEAD_MAX_TRIES,
  checkoutLeadWhatsAppText,
  leadCallPriority,
  orderSourceLabel,
  toBdInternationalDigits,
  type CheckoutLeadDto,
  type RecordCheckoutLeadActionInput,
  type StaffReason,
} from "@clothing-brand/shared";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState, ErrorState } from "@/components/ui/empty-state";
import { useStaffReasons } from "@/hooks/use-staff-reasons";
import * as leadsApi from "@/lib/api/checkout-leads";
import * as settingsApi from "@/lib/api/settings";
import { formatPrice, formatStoreDateTime, timeAgo } from "@/lib/format";
import { resolveImageUrl } from "@/lib/image-url";
import { cn } from "@/lib/utils";
import { CallLink } from "@/components/admin/softphone/call-link";
import { useCallEnded } from "@/components/admin/softphone/softphone-provider";
import { SourceLogo } from "@/components/admin/orders/order-source";
import { LeadDeliveryCheck, LeadOrderHistory, callLaterPicks, leadKeys, useLeadAction, useNotInterested } from "@/components/admin/leads/lead-bits";
import { AutoDialCountdown, DoneFlash, FLASH_MS, QueueFooter, type Flash } from "./calling-parts";
import { CardSkeleton } from "./order-queue";
import { forgetRunList, rememberInRun, runList } from "./calling-run";
import { UiText } from "@/components/ui/ui-text";

// New order is a big form: it loads when someone actually wants to order, not with calling mode.
const NewOrderForm = dynamic(() => import("@/components/admin/orders/new-order-form").then((m) => m.NewOrderForm), { loading: () => <CardSkeleton /> });


/** Incomplete orders that are due now, best first (leadCallPriority) — the same list the Incomplete page shows. */
const NONE: ReadonlySet<string> = new Set();

export function useDueLeads(skipped: ReadonlySet<string> = NONE) {
  const list = useQuery({ queryKey: leadKeys.list("open"), queryFn: () => leadsApi.listCheckoutLeads("open"), refetchInterval: 60_000 });
  const due = useMemo(() => {
    const now = new Date();
    return (list.data?.leads ?? [])
      .filter((l) => new Date(l.nextCallAt).getTime() <= now.getTime() && !skipped.has(l.id))
      .sort((a, b) => leadCallPriority(b, now) - leadCallPriority(a, now));
  }, [list.data, skipped]);
  const later = useMemo(() => (list.data?.leads ?? []).filter((l) => new Date(l.nextCallAt).getTime() > Date.now()), [list.data]);
  return { list, due, later };
}

function flashFor(input: RecordCheckoutLeadActionInput, reasons: readonly StaffReason[]): Flash {
  if (input.action === "NO_ANSWER") return { tone: "neutral", title: "No answer", detail: "Saved — they come back for another try" };
  if (input.action === "CALL_LATER") return { tone: "neutral", title: "Call later", detail: input.callAt ? formatStoreDateTime(input.callAt.toISOString()) : undefined };
  if (input.action === "NOT_INTERESTED") return { tone: "neutral", title: "Closed", detail: reasons.find((r) => r.id === input.reasonId)?.label };
  if (input.action === "DO_NOT_CONTACT") return { tone: "neutral", title: "Won't call again" };
  return { tone: "neutral", title: "Saved" };
}

/**
 * Incomplete orders (checkout leads), one at a time: call, then tap what happened — "Make the order" opens New order
 * right here, over the card, with their bag filled in; saving it moves on to the next shopper. Leads have no claim: one
 * is gone from everyone's queue as soon as a call is written down.
 */
export function LeadQueue({ autoDial, onDone }: { autoDial: boolean; onDone: () => void }) {
  const reasons = useStaffReasons("lead");
  const queryClient = useQueryClient();
  // Skips outlive leaving calling mode (calling-run.ts): coming back carries on after them.
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(() => new Set(runList("skippedLeads")));
  // The shopper whose order is being made, over their card.
  const [ordering, setOrdering] = useState<string | null>(null);
  const [flash, setFlash] = useState<Flash | null>(null);
  // A lead whose outcome is saved stays hidden while the list refreshes behind the flash.
  const [handled, setHandled] = useState<ReadonlySet<string>>(new Set());
  const hidden = useMemo(() => new Set([...skipped, ...handled]), [skipped, handled]);
  const { list, due, later } = useDueLeads(hidden);
  const lead = due[0];
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (flashTimer.current && clearTimeout(flashTimer.current)), []);

  if (list.error) return <ErrorState onRetry={() => void list.refetch()} />;
  if (list.isLoading) return <CardSkeleton />;
  if (!lead && !flash) {
    const nextAt = later.map((l) => l.nextCallAt).sort()[0];
    return (
      <EmptyState
        icon={PartyPopper}
        title={skipped.size ? "Everyone else is called" : "Nobody to call right now"}
        description={
          skipped.size
            ? `You skipped ${skipped.size}. Call them now, or leave them for later.`
            : nextAt
              ? `The next one is due ${formatStoreDateTime(nextAt)}. People who leave checkout show up here after 15 minutes.`
              : "People who type their number at checkout and leave show up here after 15 minutes."
        }
        action={
          skipped.size ? (
            <Button
              variant="outline"
              onClick={() => {
                forgetRunList("skippedLeads");
                setSkipped(new Set());
              }}
            >
              Call the skipped ones
            </Button>
          ) : undefined
        }
      />
    );
  }

  const done = (id: string, input: RecordCheckoutLeadActionInput) => {
    setHandled((h) => new Set([...h, id]));
    setFlash(flashFor(input, reasons));
    onDone();
    flashTimer.current = setTimeout(() => setFlash(null), FLASH_MS);
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {lead && (
        <LeadCallCard
          key={lead.id}
          lead={lead}
          autoDial={autoDial && !flash && !ordering}
          left={due.length}
          onDone={done}
          onOrder={() => setOrdering(lead.id)}
          onSkip={() => {
            rememberInRun("skippedLeads", lead.id);
            setSkipped((s) => new Set([...s, lead.id]));
          }}
        />
      )}
      {ordering && (
        // A dialog of its own: Escape belongs to the form while it is open, not to calling mode.
        <div role="dialog" aria-modal="true" aria-label="Make the order" className="absolute inset-0 z-raised overflow-y-auto bg-canvas px-4 pb-6" data-testid="calling-order-form">
          <div className="max-w-5xl">
            <NewOrderForm
              embedded={{
                leadId: ordering,
                onClose: () => setOrdering(null),
                onCreated: (order) => {
                  const id = ordering;
                  setOrdering(null);
                  setHandled((h) => new Set([...h, id]));
                  setFlash({ tone: "success", title: "Order made", detail: `${order.orderNumber} · ${order.customerName}` });
                  void queryClient.invalidateQueries({ queryKey: leadKeys.all });
                  onDone();
                  flashTimer.current = setTimeout(() => setFlash(null), FLASH_MS);
                },
              }}
            />
          </div>
        </div>
      )}
      {flash && <DoneFlash flash={flash} />}
    </div>
  );
}

function LeadCallCard({
  lead,
  autoDial,
  left,
  onDone,
  onOrder,
  onSkip,
}: {
  lead: CheckoutLeadDto;
  autoDial: boolean;
  left: number;
  onDone: (id: string, input: RecordCheckoutLeadActionInput) => void;
  onOrder: () => void;
  onSkip: () => void;
}) {
  // Why they asked to be called later: one tap instead of typing during a call.
  const laterNotes = useStaffReasons("callback").map((r) => r.label);
  const settings = useQuery({ queryKey: ["settings"], queryFn: settingsApi.getSettings, staleTime: 5 * 60 * 1000 });
  const [step, setStep] = useState<"outcomes" | "later" | "no">("outcomes");
  const [laterNote, setLaterNote] = useState("");
  const act = useLeadAction(lead.id, { quiet: true, onDone: (_after, input) => input.action !== "WHATSAPP_SENT" && onDone(lead.id, input) });
  const no = useNotInterested();
  // A browser call to this shopper that nobody answered (or that was busy) is written down by itself and the next
  // shopper comes up — the operator only taps what was said on calls that got through. Never closes on a real talk.
  useCallEnded((e) => {
    // Called again straight after nobody picked up: still the one try already written down.
    if (e.direction !== "out" || e.redial || act.isPending || step !== "outcomes") return;
    if (toBdInternationalDigits(e.number) !== toBdInternationalDigits(lead.phone)) return;
    if (e.result === "NO_ANSWER" || e.result === "BUSY") act.mutate({ action: "NO_ANSWER", note: e.result === "BUSY" ? "Busy (browser call)" : "Browser call" });
  });
  const address = [lead.shippingAddressLine, lead.shippingArea, lead.shippingDistrict].filter(Boolean).join(", ");
  const waText = checkoutLeadWhatsAppText(lead, settings.data?.settings.storeName || "আমাদের দোকান", lead.resumeUrl);
  const soldOut = lead.items.filter((i) => !i.available).length;
  const lastTry = lead.attempts + 1 >= CHECKOUT_LEAD_MAX_TRIES;
  const noteLines = (lead.note ?? "").split("\n").filter((l) => l.trim());
  const lastNotes = noteLines.slice(-2).join("\n");
  const olderNotes = noteLines.slice(0, -2).join("\n");

  return (
    <>
      <main className="ui-slide-from-right min-h-0 flex-1 overflow-y-auto px-4 pb-6 pt-2">
        {/* Phones: who, then the call, then the bag. Wide screens: who and the bag on the left, the call on the right. */}
        <div className="grid max-w-5xl grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start">
          <div className="contents lg:block lg:space-y-4">
          <section aria-label="Shopper">
            <div className="rounded-2xl bg-surface p-4 shadow-sm ring-1 ring-line-subtle sm:p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-3">
                  {lead.trafficSource && (
                    <span className="mt-1" title={lead.trafficSource ? `Came from ${orderSourceLabel(lead.trafficSource)}` : "Source not known"}>
                      <SourceLogo channel={lead.trafficSource?.channel ?? "other"} size={32} />
                    </span>
                  )}
                  <div className="min-w-0">
                    <h2 className="truncate text-xl font-semibold tracking-tight text-fg">{lead.name || "No name given"}</h2>
                    <p className="mt-0.5 text-base tabular-nums text-fg">{lead.phone}</p>
                    <p className="mt-1 text-sm text-fg-muted">
                      Left {timeAgo(lead.lastActivityAt)} · {lead.source === "LANDING" ? "landing page" : "checkout"}
                      {lead.attempts > 0 && <span className="font-medium text-warning-fg"> · {lead.attempts} unanswered</span>}
                    </p>
                  </div>
                </div>
                <p className="shrink-0 text-right text-xl font-semibold tabular-nums text-fg">{formatPrice(lead.value)}</p>
              </div>
              {address ? (
                <p className="mt-3 text-sm text-fg">
                  <span className="mr-1.5 rounded-full bg-success-100 px-2 py-0.5 text-xs font-medium text-success-fg"><UiText>Gave address</UiText></span>
                  {address}
                </p>
              ) : (
                <p className="mt-3 text-sm text-fg-muted"><UiText>No address yet — ask for it on the call.</UiText></p>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <LeadDeliveryCheck lead={lead} canCheck />
                <LeadOrderHistory lead={lead} />
              </div>
              {/* What was said last time (the newest two lines of the notes) — read before the phone is answered. */}
              {lastNotes && (
                <p className="mt-3 whitespace-pre-line rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning-fg" data-testid="lead-last-notes">
                  <span className="font-medium"><UiText>Last time:</UiText> </span>
                  {lastNotes}
                </p>
              )}
              {/* The same number already has an order on its way: one call settles both, and no second order by mistake. */}
              {lead.history.open > 0 && (
                <p className="mt-3 rounded-lg bg-info-soft px-3 py-2 text-sm text-info-fg" data-testid="lead-open-orders">
                  This number already has {lead.history.open} order{lead.history.open === 1 ? "" : "s"} in progress.{" "}
                  <a href={`/admin/orders?q=${encodeURIComponent(lead.phone)}`} target="_blank" rel="noreferrer" className="font-medium underline underline-offset-2">
                    See {lead.history.open === 1 ? "it" : "them"}
                  </a>{" "}
                  before making another.
                </p>
              )}
            </div>
          </section>

          <section aria-label="In the bag" className="max-lg:order-last">
            <div className="rounded-2xl bg-surface p-4 shadow-sm ring-1 ring-line-subtle sm:p-5">
              <p className="text-xs font-semibold text-fg-muted"><UiText>In the bag</UiText></p>
              <ul className="mt-2 space-y-2">
                {lead.items.map((item) => (
                  <li key={item.variantId} className={cn("flex items-center gap-3", !item.available && "opacity-60")}>
                    <span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-surface-muted">
                      {item.imageUrl && <Image src={resolveImageUrl(item.imageUrl)} alt="" fill sizes="48px" className="object-cover" />}
                    </span>
                    <span className="min-w-0 flex-1 text-sm">
                      <span className="block truncate font-medium text-fg">{item.productName}</span>
                      <span className="text-fg-muted">
                        {[item.size, item.color].filter(Boolean).join(" / ") || "One size"} × {item.quantity}
                        {!item.available && <span className="ml-1.5 font-medium text-danger-fg"><UiText>sold out</UiText></span>}
                      </span>
                    </span>
                    <span className="shrink-0 text-sm tabular-nums text-fg">{formatPrice(item.price * item.quantity)}</span>
                  </li>
                ))}
              </ul>
              {soldOut > 0 && <p className="mt-2 text-xs text-fg-muted"><UiText>Offer another size or colour for the sold-out item.</UiText></p>}
              {olderNotes && <p className="mt-2 whitespace-pre-line text-xs text-fg-subtle">{olderNotes}</p>}
            </div>
          </section>

          </div>

          <section aria-label="The call" className="space-y-3">
            <AutoDialCountdown enabled={autoDial} dialKey={lead.id} phone={lead.phone} name={lead.name ?? lead.phone} />
            <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
              <CallLink
                phone={lead.phone}
                name={lead.name || undefined}
                className="flex min-h-[52px] items-center justify-center gap-2 rounded-xl bg-accent px-4 text-base font-semibold text-accent-fg transition-opacity hover:opacity-90"
              >
                <Phone size={18} aria-hidden="true" /> Call {lead.phone}
              </CallLink>
              <a
                href={`https://wa.me/${toBdInternationalDigits(lead.phone)}?text=${encodeURIComponent(waText)}`}
                target="_blank"
                rel="noreferrer"
                onClick={() => act.mutate({ action: "WHATSAPP_SENT" })}
                className={cn(buttonVariants({ variant: "outline" }), "min-h-[52px] px-4")}
                aria-label="Send the bag link on WhatsApp"
              >
                <MessageCircle size={18} aria-hidden="true" /> <span className="max-sm:sr-only"><UiText>WhatsApp</UiText></span>
              </a>
            </div>

            <div className="rounded-2xl bg-surface p-4 shadow-sm ring-1 ring-line-subtle">
              {step === "outcomes" && (
                <>
                  <p className="mb-2.5 text-sm font-medium text-fg"><UiText>What happened on the call?</UiText></p>
                  <div className="grid grid-cols-2 gap-2" role="group" aria-label="What happened on the call?">
                    <Button variant="primary" className="col-span-2 min-h-[48px] justify-center" disabled={act.isPending} onClick={onOrder} data-testid="lead-make-order">
                      <ShoppingBag size={16} aria-hidden="true" /> Wants it — make the order
                    </Button>
                    <Button variant="outline" className="min-h-[44px] justify-center" loading={act.isPending && act.variables?.action === "NO_ANSWER"} disabled={act.isPending} onClick={() => act.mutate({ action: "NO_ANSWER" })}>
                      <PhoneOff size={15} aria-hidden="true" /> No answer
                    </Button>
                    <Button variant="outline" className="min-h-[44px] justify-center" disabled={act.isPending} onClick={() => setStep("later")}>
                      <CalendarClock size={15} aria-hidden="true" /> Call later
                    </Button>
                    <Button variant="outline" className="col-span-2 min-h-[44px] justify-center text-danger-fg" disabled={act.isPending} onClick={() => setStep("no")}>
                      <UserX size={15} aria-hidden="true" /> Not interested
                    </Button>
                  </div>
                  <p className="mt-2 text-xs text-fg-muted">
                    {lastTry ? "This is the last try — another no answer closes it." : `Try ${lead.attempts + 1} of ${CHECKOUT_LEAD_MAX_TRIES}. An unanswered browser call is written down by itself.`}
                  </p>
                </>
              )}
              {step === "later" && (
                <StepFrame title="When to call again?" onBack={() => setStep("outcomes")}>
                  {/* Why first (optional), then when: tapping a time saves both and moves on. */}
                  <div className="mb-2 flex flex-wrap gap-1.5" role="group" aria-label="Why later?">
                    {laterNotes.map((n) => (
                      <button
                        key={n}
                        type="button"
                        aria-pressed={laterNote === n}
                        onClick={() => setLaterNote(laterNote === n ? "" : n)}
                        className={cn("min-h-[36px] rounded-full border px-3 text-sm transition-colors", laterNote === n ? "border-accent bg-accent/10 font-medium text-fg" : "border-line text-fg-muted hover:text-fg")}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                  <Input aria-label="Note for the next call" placeholder="Note (optional) — what they said" value={laterNote} maxLength={200} onChange={(e) => setLaterNote(e.target.value)} className="mb-2.5" />
                  <div className="grid grid-cols-2 gap-2">
                    {callLaterPicks().map((p) => (
                      <Button
                        key={p.label}
                        variant="outline"
                        className="min-h-[44px] justify-center"
                        disabled={act.isPending}
                        onClick={() => act.mutate({ action: "CALL_LATER", callAt: p.at, note: laterNote.trim() || undefined })}
                      >
                        {p.label}
                      </Button>
                    ))}
                  </div>
                  <p className="mt-2 text-xs text-fg-muted"><UiText>Nobody is asked to call them before that time. Outside 10:00–21:00 it waits for the next morning.</UiText></p>
                </StepFrame>
              )}
              {step === "no" && (
                <StepFrame title="Why didn't they order?" onBack={() => setStep("outcomes")}>
                  {no.fields}
                  <Button className="mt-3 min-h-[44px] w-full" disabled={!no.ready} loading={act.isPending} onClick={() => act.mutate(no.input())}>
                    Close it
                  </Button>
                </StepFrame>
              )}
            </div>
          </section>
        </div>
      </main>

      <QueueFooter>
        <Button variant="outline" className="min-h-[44px] flex-1 sm:flex-none" onClick={onSkip} disabled={act.isPending} data-testid="calling-skip">
          <SkipForward size={16} aria-hidden="true" /> Skip
        </Button>
        <span className="ml-auto text-sm tabular-nums text-fg-muted">{left > 1 ? `${left - 1} more after this` : "Last one"}</span>
      </QueueFooter>
    </>
  );
}

function StepFrame({ title, onBack, children }: { title: string; onBack: () => void; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-2.5 flex items-center justify-between">
        <p className="text-sm font-medium text-fg">{title}</p>
        <button type="button" aria-label="Back" onClick={onBack} className="flex h-9 w-9 items-center justify-center rounded-full text-fg-muted hover:bg-accent/[0.05]">
          <X size={16} />
        </button>
      </div>
      {children}
    </div>
  );
}
