"use client";

import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fittingConditions, offeredOwnTags, ruleStepFits, ruleSubject } from "@clothing-brand/shared";
import { ChevronRight, Plus, Trash2, Workflow } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Drawer } from "@/components/ui/drawer";
import { EmptyState, ErrorState } from "@/components/ui/empty-state";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { ListPage } from "@/components/admin/patterns/list-page";
import { useOwnTags } from "@/hooks/use-own-tags";
import { describeApiError } from "@/lib/api-client";
import * as api from "@/lib/api/automation";
import { CHANGE_STATUSES, triggerNamesStatus, WAIT_STATUSES, type Rule, type RuleAction, type RuleConditions, type RuleInput, type RuleStatus, type RuleTrigger } from "@/lib/api/automation";
import { listCategories } from "@/lib/api/categories";
import { getSettings } from "@/lib/api/settings";
import { getTaskPeople, taskSubjectHref } from "@/lib/api/tasks";
import { RuleSmsStep } from "@/components/admin/settings/rule-sms-step";
import { useProviderCapabilities } from "@/hooks/use-provider-capabilities";
import { RuleHistory } from "@/components/admin/settings/rule-history";
import { formatStoreDateTime, storeCurrencySymbol } from "@/lib/format";
import { ownStatusName } from "@/lib/status";
import { UiText, useUiWords } from "@/components/ui/ui-text";
import { listWords } from "@/lib/ui-words";

const rulesKey = ["automation-rules"] as const;
const runsKey = ["automation-runs"] as const;

const STATUS_LABEL: Record<RuleStatus, string> = {
  PENDING: "Not confirmed",
  CONFIRMED: "Confirmed",
  PROCESSING: "Processing",
  PACKED: "Packed",
  SHIPPED: "Shipped",
  DELIVERED: "Delivered",
  PARTIALLY_DELIVERED: "Partly delivered",
  CANCELLED: "Cancelled",
  RETURNED: "Returned",
};

/** The store's own name for a status, or how this page words it. */
const statusWord = (s: RuleStatus) => ownStatusName(s) ?? STATUS_LABEL[s];

const ACTION_LABEL: Record<RuleAction["type"], string> = {
  task: "Add a task to My work",
  assign_calls: "Give the calls to",
  hold: "Hold for a follow-up",
  note: "Write a note on the order",
  tag: "Put a tag on",
  sms: "Send the customer an SMS",
  alert: "Ring the bell",
};

/** "4 hours", "2 days". */
function waitText(hours: number) {
  return hours >= 24 && hours % 24 === 0 ? `${hours / 24} day${hours > 24 ? "s" : ""}` : `${hours} hour${hours > 1 ? "s" : ""}`;
}
/** Wait choices in the editor; a saved wait outside them is offered too. */
const WAIT_CHOICES = [1, 2, 3, 4, 6, 8, 12, 24, 48, 72, 96, 120, 168, 336];

function WhenText({ r }: { r: Pick<Rule, "trigger" | "statusTo" | "afterHours"> }) {
  const t = useUiWords();
  const status = (s: RuleStatus) => <>{t(statusWord(s)).toLowerCase()}</>;
  if (r.trigger === "PLACED") return <UiText>A new order comes in</UiText>;
  if (r.trigger === "PAID") return <UiText>A customer pays</UiText>;
  if (r.trigger === "RETURN_ASKED") return <UiText>A customer asks for a return or exchange</UiText>;
  if (r.trigger === "STOCK_LOW") return <UiText>A product runs low</UiText>;
  if (r.trigger === "LEAD_LEFT") return <UiText>Someone leaves without ordering</UiText>;
  if (r.trigger === "WAITING") return <UiText>An order is still {status(r.statusTo ?? "PENDING")} after {<>{t(waitText(r.afterHours ?? 1))}</>}</UiText>;
  return <UiText>An order becomes {status(r.statusTo ?? "DELIVERED")}</UiText>;
}

/** Hold and who-calls only fit an order that still waits for its confirmation call. */
const forUnconfirmed = (d: Pick<RuleInput, "trigger" | "statusTo">) => d.trigger === "PLACED" || (d.trigger === "WAITING" && d.statusTo === "PENDING");
/** Whether a step can be taken when the rule runs then. */
const stepFits = (d: Pick<RuleInput, "trigger" | "statusTo">, type: RuleAction["type"]) =>
  ruleStepFits(d.trigger, type) && (forUnconfirmed(d) || (type !== "assign_calls" && type !== "hold"));

/** One step of the rule's flow (ERP OS W7): a numbered dot on a line that runs to the next step, so When → Only if → Then
 * reads top to bottom as one path. */
function FlowStep({ n, title, last = false, children }: { n: number; title: string; last?: boolean; children: ReactNode }) {
  const id = `rule-step-${n}`;
  return (
    <div role="group" aria-labelledby={id} className="relative pl-9" data-testid="rule-flow-step">
      {!last && <span aria-hidden="true" className="absolute -bottom-6 left-3 top-8 w-px bg-line-subtle" />}
      <span aria-hidden="true" className="absolute left-0 top-0 flex size-6 items-center justify-center rounded-full bg-accent/[0.06] text-xs font-semibold tabular-nums text-fg">
        {n}
      </span>
      <h3 id={id} className="ui-group-label mb-3 flex h-6 items-center">
        <UiText>{title}</UiText>
      </h3>
      <div className="space-y-3">{children}</div>
    </div>
  );
}

/** Who a task is for, when it is for anyone in that role. */
const TASK_FOR = { OWNER: "task for the owner:", MANAGER: "task for a manager:", STAFF: "task for staff:" } as const;

function actionText(a: RuleAction, people: Map<string, string>, tags: Map<string, string>, t: (phrase: string) => string) {
  switch (a.type) {
    case "task":
      return `${a.assigneeId ? `${t("task for")} ${people.get(a.assigneeId) ?? t("a teammate")}:` : a.role ? t(TASK_FOR[a.role]) : t("task")} "${a.title}"${a.due === "tomorrow" ? `, ${t("tomorrow")}` : ""}`;
    case "assign_calls":
      return `${t("calls to")} ${people.get(a.adminId) ?? t("a teammate")}`;
    case "hold":
      return t(`hold ${a.hours} h`);
    case "note":
      return `${t("note")} "${a.text}"`;
    case "tag":
      return `${t(a.on === "order" ? "tag the order" : "tag the customer")} ${tags.get(a.tagId) ?? t("(tag gone)")}`;
    case "sms":
      return t("SMS to the customer");
    case "alert":
      return `${t("bell")} "${a.title}"`;
  }
}

/** Ready-made rules the owner can start from: opened in the editor, saved only when they say so. */
const STARTERS: Array<{ label: string; hint: string; input: RuleInput }> = [
  {
    label: "Big COD outside Dhaka",
    hint: "Hold it and ask for the delivery charge first",
    input: {
      name: "Big COD outside Dhaka",
      trigger: "PLACED",
      conditions: { minTotal: 3000, payment: ["COD"], dhaka: "outside" },
      actions: [
        { type: "hold", hours: 2, note: "Ask for the delivery charge in advance" },
        { type: "task", title: "Ask for the delivery charge before confirming", due: "today", role: null, assigneeId: null },
      ],
    },
  },
  {
    label: "Risky customer",
    hint: "A task to call before confirming",
    input: {
      name: "Risky customer — call first",
      trigger: "PLACED",
      conditions: { risk: "medium" },
      actions: [{ type: "task", title: "Call before confirming — weak delivery record", due: "today", role: null, assigneeId: null }],
    },
  },
  {
    label: "Bulk order, 10 pieces or more",
    hint: "Ring the bell and check stock and price first",
    input: {
      name: "Bulk order",
      trigger: "PLACED",
      conditions: { minPieces: 10 },
      actions: [
        { type: "alert", title: "Bulk order" },
        { type: "task", title: "Check stock and price before confirming", due: "today", role: null, assigneeId: null },
      ],
    },
  },
  {
    label: "Customer paid",
    hint: "Tell packing, so paid orders go first",
    input: {
      name: "Customer paid",
      trigger: "PAID",
      conditions: {},
      actions: [{ type: "note", text: "Paid: pack this one first" }],
    },
  },
  {
    label: "Return or exchange asked",
    hint: "A call the same day often saves the sale",
    input: {
      name: "Return or exchange asked",
      trigger: "RETURN_ASKED",
      conditions: {},
      actions: [{ type: "task", title: "Call about the return: what went wrong?", due: "today", role: null, assigneeId: null }],
    },
  },
  {
    label: "Not confirmed in 4 hours",
    hint: "A task to call again, so no order is forgotten",
    input: {
      name: "Not confirmed in 4 hours",
      trigger: "WAITING",
      statusTo: "PENDING",
      afterHours: 4,
      conditions: {},
      actions: [{ type: "task", title: "Call again — still not confirmed", due: "today", role: null, assigneeId: null }],
    },
  },
  {
    label: "Parcel out 5 days",
    hint: "Check with the courier when it's slow",
    input: {
      name: "Parcel out 5 days",
      trigger: "WAITING",
      statusTo: "SHIPPED",
      afterHours: 120,
      conditions: {},
      actions: [{ type: "task", title: "Check with the courier — parcel out 5 days", due: "today", role: null, assigneeId: null }],
    },
  },
  {
    label: "Running low",
    hint: "A task to order more, while some are left",
    input: {
      name: "Running low",
      trigger: "STOCK_LOW",
      conditions: {},
      actions: [{ type: "task", title: "Order more", due: "today", role: null, assigneeId: null }],
    },
  },
  {
    label: "Left without ordering",
    hint: "Call the bigger baskets the same day",
    input: {
      name: "Left without ordering",
      trigger: "LEAD_LEFT",
      conditions: { minTotal: 3000 },
      actions: [{ type: "task", title: "Call: left without ordering", due: "today", role: null, assigneeId: null }],
    },
  },
  {
    label: "Thank after delivery",
    hint: "Next day, ask how it went",
    input: {
      name: "Thank after delivery",
      trigger: "STATUS",
      statusTo: "DELIVERED",
      conditions: {},
      actions: [{ type: "task", title: "Message the customer: how was it? Ask for a review", due: "tomorrow", role: null, assigneeId: null }],
    },
  },
];

interface Draft extends RuleInput {
  id: string | null;
}

const blankAction = (type: RuleAction["type"]): RuleAction =>
  type === "task"
    ? { type, title: "", due: "today", assigneeId: null, role: null }
    : type === "assign_calls"
      ? { type, adminId: "" }
      : type === "hold"
        ? { type, hours: 2 }
        : type === "note"
          ? { type, text: "" }
          : type === "tag"
            ? { type, on: "order", tagId: "" }
            : type === "sms"
              ? { type, text: "" }
          : { type, title: "" };

function actionReady(a: RuleAction) {
  if (a.type === "task") return a.title.trim().length > 0;
  if (a.type === "assign_calls") return a.adminId.length > 0;
  if (a.type === "tag") return a.tagId.length > 0;
  if (a.type === "note" || a.type === "sms") return a.text.trim().length > 0;
  if (a.type === "alert") return a.title.trim().length > 0;
  return a.hours >= 1 && a.hours <= 72;
}

/** The store's own order SMS go out on these (SMS messages). */
const STORE_SMS_STATUSES: RuleStatus[] = ["CONFIRMED", "SHIPPED", "DELIVERED", "CANCELLED"];

const ADDED: Record<RuleTrigger, string> = {
  PLACED: "Rule added — it runs on the next order",
  STATUS: "Rule added — it runs on the next order",
  WAITING: "Rule added — it checks every 15 minutes",
  PAID: "Rule added — it runs on the next payment",
  RETURN_ASKED: "Rule added — it runs on the next request",
  STOCK_LOW: "Rule added — it checks every 15 minutes",
  LEAD_LEFT: "Rule added — it checks every 15 minutes",
};

const timesText = (n: number) => (n === 1 ? "once" : `${n} times`);

function numberOrUndefined(v: string) {
  const n = Number(v);
  return v.trim() === "" || !Number.isFinite(n) || n < 0 ? undefined : n;
}

function RuleEditor({ draft, onClose }: { draft: Draft; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [d, setD] = useState<Draft>(draft);
  const set = (patch: Partial<Draft>) => setD((cur) => ({ ...cur, ...patch }));
  const setCond = (patch: Partial<RuleConditions>) =>
    setD((cur) => {
      const next = { ...cur.conditions, ...patch } as Record<string, unknown>;
      for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k];
      return { ...cur, conditions: next as RuleConditions };
    });
  const setAction = (i: number, a: RuleAction) => set({ actions: d.actions.map((x, j) => (j === i ? a : x)) });
  const people = useQuery({ queryKey: ["task-people"], queryFn: getTaskPeople, staleTime: 5 * 60_000 });
  const subject = ruleSubject(d.trigger);
  const categories = useQuery({ queryKey: ["categories"], queryFn: () => listCategories(), staleTime: 5 * 60_000, enabled: subject === "PRODUCT" });
  const settings = useQuery({ queryKey: ["settings"], queryFn: getSettings, staleTime: 5 * 60 * 1000 });
  const storeName = settings.data?.settings.storeName ?? "";
  const { sms: smsWorks, loaded } = useProviderCapabilities();
  const ownTags = useOwnTags();
  const tagsFor = (on: "order" | "customer") => offeredOwnTags(ownTags, on === "order" ? "orders" : "customers");

  // Live "how often would this have run" — refreshed shortly after the conditions settle.
  const previewOf = (x: Draft) => ({ trigger: x.trigger, statusTo: triggerNamesStatus(x.trigger) ? (x.statusTo ?? null) : null, afterHours: x.trigger === "WAITING" ? (x.afterHours ?? null) : null, conditions: x.conditions });
  const [previewInput, setPreviewInput] = useState(() => previewOf(d));
  useEffect(() => {
    const t = setTimeout(() => setPreviewInput(previewOf(d)), 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the fields the preview reads
  }, [d.trigger, d.statusTo, d.afterHours, d.conditions]);
  const preview = useQuery({
    queryKey: ["automation-preview", previewInput],
    queryFn: () => api.previewRule(previewInput),
    placeholderData: keepPreviousData,
    enabled: !triggerNamesStatus(previewInput.trigger) || (Boolean(previewInput.statusTo) && (previewInput.trigger !== "WAITING" || Boolean(previewInput.afterHours))),
  });

  const done = (message: string) => {
    toast.success(message);
    queryClient.invalidateQueries({ queryKey: rulesKey });
    onClose();
  };
  const save = useMutation({
    mutationFn: () => {
      const body: RuleInput = {
        name: d.name.trim(),
        enabled: d.enabled,
        trigger: d.trigger,
        statusTo: triggerNamesStatus(d.trigger) ? d.statusTo : null,
        afterHours: d.trigger === "WAITING" ? d.afterHours : null,
        conditions: d.conditions,
        actions: d.actions,
      };
      return d.id ? api.updateRule(d.id, body) : api.createRule(body);
    },
    onSuccess: () => done(d.id ? "Rule saved" : ADDED[d.trigger]),
    onError: (err) => toast.error(describeApiError(err, "Couldn't save the rule")),
  });
  const remove = useMutation({
    mutationFn: () => api.deleteRule(d.id!),
    onSuccess: () => done("Rule deleted"),
    onError: (err) => toast.error(describeApiError(err, "Couldn't delete the rule")),
  });

  const namesStatus = triggerNamesStatus(d.trigger);
  const waiting = d.trigger === "WAITING";
  const actionTypes = (Object.keys(ACTION_LABEL) as RuleAction["type"][]).filter((t) => stepFits(d, t));
  /** One SMS a rule. */
  const offered = (t: RuleAction["type"], i: number) => t !== "sms" || d.actions[i]?.type === "sms" || !d.actions.some((a) => a.type === "sms");
  const ready =
    d.name.trim().length > 0 && d.actions.length > 0 && d.actions.every(actionReady) && (!namesStatus || Boolean(d.statusTo)) && (!waiting || Boolean(d.afterHours));
  const waitChoices = d.afterHours && !WAIT_CHOICES.includes(d.afterHours) ? [...WAIT_CHOICES, d.afterHours].sort((a, b) => a - b) : WAIT_CHOICES;
  /** Changing when the rule runs drops conditions and steps that no longer fit it. */
  const setWhen = (patch: Pick<Draft, "trigger" | "statusTo" | "afterHours">) => {
    const next = { ...d, ...patch };
    set({ ...patch, conditions: fittingConditions(next.trigger, d.conditions), actions: d.actions.filter((a) => stepFits(next, a.type)) });
  };
  const c = d.conditions;

  function submit(e: FormEvent) {
    e.preventDefault();
    if (ready) save.mutate();
  }

  return (
    <form onSubmit={submit} className="space-y-6 px-6 py-5 max-sm:px-4">
      <Field label="Name" htmlFor="rule-name">
        <Input id="rule-name" value={d.name} onChange={(e) => set({ name: e.target.value })} maxLength={80} placeholder="e.g. Big COD outside Dhaka" required />
      </Field>

      <FlowStep n={1} title="When">
        <div className={waiting ? "grid gap-3 sm:grid-cols-3" : namesStatus ? "grid gap-3 sm:grid-cols-2" : "grid gap-3"}>
          <Field label="This happens" htmlFor="rule-when">
            <Select
              id="rule-when"
              value={d.trigger}
              onChange={(e) => {
                const trigger = e.target.value as RuleTrigger;
                const statuses = trigger === "WAITING" ? WAIT_STATUSES : CHANGE_STATUSES;
                setWhen({
                  trigger,
                  statusTo: !triggerNamesStatus(trigger) ? null : d.statusTo && statuses.includes(d.statusTo) ? d.statusTo : trigger === "WAITING" ? "PENDING" : "DELIVERED",
                  afterHours: trigger === "WAITING" ? (d.afterHours ?? 4) : null,
                });
              }}
            >
              <optgroup label="Orders">
                <option value="PLACED"><UiText>A new order comes in</UiText></option>
                <option value="STATUS"><UiText>An order changes status</UiText></option>
                <option value="WAITING"><UiText>An order waits too long</UiText></option>
                <option value="PAID"><UiText>A customer pays</UiText></option>
                <option value="RETURN_ASKED"><UiText>A customer asks for a return or exchange</UiText></option>
              </optgroup>
              <optgroup label="Before an order">
                <option value="LEAD_LEFT"><UiText>Someone leaves without ordering</UiText></option>
              </optgroup>
              <optgroup label="Stock">
                <option value="STOCK_LOW"><UiText>A product runs low</UiText></option>
              </optgroup>
            </Select>
          </Field>
          {namesStatus && (
            <Field label={waiting ? "Still" : "New status"} htmlFor="rule-status">
              <Select id="rule-status" value={d.statusTo ?? ""} onChange={(e) => setWhen({ trigger: d.trigger, statusTo: e.target.value as RuleStatus, afterHours: d.afterHours })}>
                {(waiting ? WAIT_STATUSES : CHANGE_STATUSES).map((s) => (
                  <option key={s} value={s}>
                    <UiText>{statusWord(s)}</UiText>
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {waiting && (
            <Field label="After" htmlFor="rule-wait">
              <Select id="rule-wait" value={String(d.afterHours ?? "")} onChange={(e) => set({ afterHours: Number(e.target.value) })}>
                {waitChoices.map((h) => (
                  <option key={h} value={h}>
                    <UiText>{waitText(h)}</UiText>
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </div>
        {d.trigger === "PAID" && <p className="text-sm text-fg-muted"><UiText>Money paid online, or a payment you record. Not the courier&apos;s cash on delivery.</UiText></p>}
        {d.trigger === "RETURN_ASKED" && <p className="text-sm text-fg-muted"><UiText>Asked by the customer from their account. Returns your team makes don&apos;t count.</UiText></p>}
        {d.trigger === "STOCK_LOW" && <p className="text-sm text-fg-muted"><UiText>Once per product, naming the sizes that just ran low. Each product&apos;s low number is on its own page. Products you fill or buy after the sale don&apos;t count.</UiText></p>}
        {d.trigger === "LEAD_LEFT" && <p className="text-sm text-fg-muted"><UiText>They typed their number, then stopped for 15 minutes. It runs once per person, in calling hours, when they show in Incomplete orders.</UiText></p>}
        {waiting && <p className="text-sm text-fg-muted"><UiText>Checked every 15 minutes. It acts once per wait, on waits that run out after you save.</UiText></p>}
      </FlowStep>

      <FlowStep n={2} title="Only if">
        {subject === "PRODUCT" ? (
          <div className="grid grid-cols-2 gap-3">
            <Field label="How low" htmlFor="rule-low">
              <Select id="rule-low" value={c.soldOut ? "out" : "low"} onChange={(e) => setCond({ soldOut: e.target.value === "out" ? true : undefined })}>
                <option value="low"><UiText>At its low number</UiText></option>
                <option value="out"><UiText>None left</UiText></option>
              </Select>
            </Field>
            <Field label="Sold in 30 days, at least" htmlFor="rule-sold">
              <Input id="rule-sold" type="number" min={1} max={100000} step={1} inputMode="numeric" value={c.minSold ?? ""} onChange={(e) => setCond({ minSold: numberOrUndefined(e.target.value) || undefined })} placeholder="Any" />
            </Field>
            <div className="col-span-2">
              <Field label="Category" htmlFor="rule-category">
                <Select id="rule-category" value={c.categoryId ?? ""} onChange={(e) => setCond({ categoryId: e.target.value || undefined })}>
                  <option value=""><UiText>Any</UiText></option>
                  {c.categoryId && !(categories.data?.categories ?? []).some((x) => x.id === c.categoryId) && <option value={c.categoryId}><UiText>{categories.data ? "A category that is gone" : "Loading…"}</UiText></option>}
                  {(categories.data?.categories ?? []).map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          </div>
        ) : (
        <div className="grid grid-cols-2 gap-3">
          <Field label={`Total at least (${storeCurrencySymbol()})`} htmlFor="rule-min">
            <Input id="rule-min" type="number" min={0} inputMode="numeric" value={c.minTotal ?? ""} onChange={(e) => setCond({ minTotal: numberOrUndefined(e.target.value) })} placeholder="Any" />
          </Field>
          <Field label={`Total at most (${storeCurrencySymbol()})`} htmlFor="rule-max">
            <Input id="rule-max" type="number" min={0} inputMode="numeric" value={c.maxTotal ?? ""} onChange={(e) => setCond({ maxTotal: numberOrUndefined(e.target.value) })} placeholder="Any" />
          </Field>
          {subject === "ORDER" && <Field label="Payment" htmlFor="rule-pay">
            <Select id="rule-pay" value={c.payment?.[0] ?? ""} onChange={(e) => setCond({ payment: e.target.value ? [e.target.value as "COD" | "PREPAID"] : undefined })}>
              <option value=""><UiText>Any</UiText></option>
              <option value="COD"><UiText>Cash on delivery</UiText></option>
              <option value="PREPAID"><UiText>Paid online</UiText></option>
            </Select>
          </Field>}
          <Field label="Area" htmlFor="rule-area">
            <Select id="rule-area" value={c.dhaka ?? ""} onChange={(e) => setCond({ dhaka: (e.target.value || undefined) as RuleConditions["dhaka"] })}>
              <option value=""><UiText>Anywhere</UiText></option>
              <option value="inside"><UiText>Inside Dhaka</UiText></option>
              <option value="outside"><UiText>Outside Dhaka</UiText></option>
            </Select>
          </Field>
          <Field label="Came from" htmlFor="rule-via">
            <Select
              id="rule-via"
              value={c.fromAd ? "ad" : (c.via?.[0] ?? "")}
              onChange={(e) => {
                const v = e.target.value;
                setCond(subject === "LEAD" ? { fromAd: v === "ad" ? true : undefined } : v === "ad" ? { via: ["website"], fromAd: true } : { via: v ? [v as "website" | "chat" | "told"] : undefined, fromAd: undefined });
              }}
            >
              <option value=""><UiText>Anywhere</UiText></option>
              {subject === "ORDER" && <option value="website"><UiText>The website</UiText></option>}
              <option value="ad"><UiText>An ad (website)</UiText></option>
              {subject === "ORDER" && <option value="chat"><UiText>A chat</UiText></option>}
              {subject === "ORDER" && <option value="told"><UiText>Phone or shop</UiText></option>}
            </Select>
          </Field>
          <Field label="Customer" htmlFor="rule-customer">
            <Select id="rule-customer" value={c.customer ?? ""} onChange={(e) => setCond({ customer: (e.target.value || undefined) as RuleConditions["customer"] })}>
              <option value=""><UiText>Anyone</UiText></option>
              <option value="new"><UiText>First order</UiText></option>
              <option value="repeat"><UiText>Ordered before</UiText></option>
            </Select>
          </Field>
          {subject === "ORDER" && <Field label="Delivery risk" htmlFor="rule-risk">
            <Select id="rule-risk" value={c.risk ?? ""} onChange={(e) => setCond({ risk: (e.target.value || undefined) as RuleConditions["risk"] })}>
              <option value=""><UiText>Any</UiText></option>
              <option value="medium"><UiText>Medium or high</UiText></option>
              <option value="high"><UiText>High only</UiText></option>
            </Select>
          </Field>}
          <Field label="Pieces at least" htmlFor="rule-pieces">
            <Input id="rule-pieces" type="number" min={2} max={10000} step={1} inputMode="numeric" value={c.minPieces ?? ""} onChange={(e) => setCond({ minPieces: numberOrUndefined(e.target.value) })} placeholder="Any" />
          </Field>
          {subject === "ORDER" && (ownTags.length > 0 || c.tagId) && (
            <Field label="Order tagged" htmlFor="rule-tag">
              <Select id="rule-tag" value={c.tagId ?? ""} onChange={(e) => setCond({ tagId: e.target.value || undefined })}>
                <option value=""><UiText>Any or none</UiText></option>
                {ownTags
                  .filter((t) => t.id === c.tagId || tagsFor("order").includes(t))
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
              </Select>
            </Field>
          )}
        </div>
        )}
        <p className="text-sm text-fg-muted" aria-live="polite">
          <UiText>{preview.isError
            ? "Couldn't check last month."
            : preview.data
              ? subject === "PRODUCT"
                ? `Last 30 days: it would have run ${timesText(preview.data.matched)}. Products ${c.soldOut ? "sold out" : "ran low"} ${timesText(preview.data.looked)} in all.`
                : subject === "LEAD"
                ? `Last 30 days: it would have run for ${preview.data.matched} of the ${preview.data.looked} people who left.`
                : waiting
                ? `Last 30 days: it would have run on ${preview.data.matched} of the ${preview.data.looked} orders that waited that long.`
                : `Last 30 days: it would have run on ${preview.data.matched} of ${preview.data.looked} orders.`
              : "Checking last month…"}</UiText>
        </p>
      </FlowStep>

      <FlowStep n={3} title="Then" last>
        {d.actions.length === 0 && <p className="text-sm text-fg-muted"><UiText>Add at least one thing for the rule to do.</UiText></p>}
        <ol className="space-y-3">
          {d.actions.map((a, i) => (
            <li key={i} className="ui-inset space-y-3 p-3">
              <div className="flex items-center gap-2">
                <Select
                  aria-label={`Action ${i + 1}`}
                  className="min-w-0 flex-1"
                  value={a.type}
                  onChange={(e) => setAction(i, blankAction(e.target.value as RuleAction["type"]))}
                >
                  {actionTypes.filter((t) => offered(t, i)).map((t) => (
                    <option key={t} value={t}>
                      {ACTION_LABEL[t]}
                    </option>
                  ))}
                </Select>
                <Button type="button" variant="ghost" size="icon" aria-label={`Remove action ${i + 1}`} onClick={() => set({ actions: d.actions.filter((_, j) => j !== i) })}>
                  <Trash2 size={16} aria-hidden="true" />
                </Button>
              </div>
              {a.type === "task" && (
                <>
                  <Input aria-label="Task" value={a.title} onChange={(e) => setAction(i, { ...a, title: e.target.value })} maxLength={160} placeholder="e.g. Call before confirming" />
                  <div className="grid grid-cols-2 gap-3">
                    <Select
                      aria-label="For whom"
                      value={a.assigneeId ? `p:${a.assigneeId}` : a.role ? `r:${a.role}` : ""}
                      onChange={(e) => {
                        const v = e.target.value;
                        setAction(i, { ...a, assigneeId: v.startsWith("p:") ? v.slice(2) : null, role: v.startsWith("r:") ? (v.slice(2) as "OWNER" | "MANAGER" | "STAFF") : null });
                      }}
                    >
                      <option value=""><UiText>Anyone</UiText></option>
                      <option value="r:STAFF"><UiText>Any staff</UiText></option>
                      <option value="r:MANAGER"><UiText>Any manager</UiText></option>
                      {(people.data ?? []).map((p) => (
                        <option key={p.id} value={`p:${p.id}`}>
                          {p.name}
                        </option>
                      ))}
                    </Select>
                    <Select aria-label="Due" value={a.due} onChange={(e) => setAction(i, { ...a, due: e.target.value as "today" | "tomorrow" })}>
                      <option value="today"><UiText>Due today</UiText></option>
                      <option value="tomorrow"><UiText>Due tomorrow</UiText></option>
                    </Select>
                  </div>
                </>
              )}
              {a.type === "assign_calls" && (
                <Select aria-label="Who calls" value={a.adminId} onChange={(e) => setAction(i, { ...a, adminId: e.target.value })}>
                  <option value="" disabled>
                    <UiText>Choose a person…</UiText>
                  </option>
                  {(people.data ?? []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Select>
              )}
              {a.type === "hold" && (
                <div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-3">
                  <Select aria-label="For how long" value={String(a.hours)} onChange={(e) => setAction(i, { ...a, hours: Number(e.target.value) })}>
                    {[1, 2, 4, 6, 12, 24, 48].map((h) => (
                      <option key={h} value={h}>
                        <UiText>{h} hour{h > 1 ? "s" : ""}</UiText>
                      </option>
                    ))}
                  </Select>
                  <Input aria-label="Why" value={a.note ?? ""} onChange={(e) => setAction(i, { ...a, note: e.target.value || undefined })} maxLength={200} placeholder="Why (optional)" />
                </div>
              )}
              {a.type === "tag" && (
                <div className="grid grid-cols-2 gap-3">
                  <Select
                    aria-label="Tag what"
                    value={a.on}
                    onChange={(e) => {
                      const on = e.target.value as "order" | "customer";
                      setAction(i, { ...a, on, tagId: tagsFor(on).some((t) => t.id === a.tagId) ? a.tagId : "" });
                    }}
                  >
                    <option value="order"><UiText>The order</UiText></option>
                    <option value="customer"><UiText>The customer</UiText></option>
                  </Select>
                  <Select aria-label="Which tag" value={a.tagId} onChange={(e) => setAction(i, { ...a, tagId: e.target.value })} disabled={tagsFor(a.on).length === 0}>
                    <option value="" disabled>
                      <UiText>{tagsFor(a.on).length === 0 ? "No tags yet" : "Pick one"}</UiText>
                    </option>
                    {tagsFor(a.on).map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </Select>
                  {tagsFor(a.on).length === 0 && (
                    <p className="col-span-2 text-sm text-fg-muted">
                      <UiText>Make a tag first in</UiText>{" "}
                      <Link href="/admin/settings?pane=tags" className="font-medium text-fg underline">
                        <UiText>Settings › Tags</UiText>
                      </Link>
                      .
                    </p>
                  )}
                </div>
              )}
              {a.type === "sms" && (
                <RuleSmsStep
                  text={a.text}
                  onChange={(text) => setAction(i, { ...a, text })}
                  storeName={storeName}
                  works={!loaded || smsWorks}
                  matched={preview.data?.matched ?? null}
                  alsoSends={d.trigger === "PLACED" || (d.trigger === "STATUS" && STORE_SMS_STATUSES.includes(d.statusTo ?? "PENDING"))}
                />
              )}
              {a.type === "note" && <Input aria-label="Note" value={a.text} onChange={(e) => setAction(i, { ...a, text: e.target.value })} maxLength={300} placeholder="e.g. Gift — no price slip" />}
              {a.type === "alert" && <Input aria-label="Bell message" value={a.title} onChange={(e) => setAction(i, { ...a, title: e.target.value })} maxLength={120} placeholder="e.g. Big order in" />}
            </li>
          ))}
        </ol>
        {d.actions.length < 5 && (
          <Button type="button" variant="outline" size="sm" onClick={() => set({ actions: [...d.actions, blankAction("task")] })}>
            <Plus size={16} aria-hidden="true" /> Add a step
          </Button>
        )}
        <p className="text-sm text-fg-muted"><UiText>A rule never books a courier, changes a price or cancels an order.</UiText></p>
      </FlowStep>

      <div className="flex items-center gap-2 text-sm text-fg-muted">
        <Switch checked={d.enabled ?? true} onChange={(enabled) => set({ enabled })} aria-label="Rule on" />
        <UiText>{(d.enabled ?? true) ? (subject === "ORDER" ? "On — runs on every order that fits" : subject === "PRODUCT" ? "On — runs on every product that fits" : "On — runs on everyone that fits") : "Off — saved, not running"}</UiText>
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-line-subtle pt-4">
        {d.id ? (
          <Button
            type="button"
            variant="ghost"
            className="text-danger-fg"
            disabled={remove.isPending}
            onClick={() => {
              if (window.confirm(`Delete the rule "${d.name}"? Its log goes with it; what it already did stays.`)) remove.mutate();
            }}
          >
            Delete rule
          </Button>
        ) : (
          <span />
        )}
        <div className="flex gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={save.isPending || !ready}>
            {d.id ? "Save" : "Add rule"}
          </Button>
        </div>
      </div>
    </form>
  );
}

function RecentRuns() {
  const runs = useQuery({ queryKey: runsKey, queryFn: () => api.listRuleRuns({ take: 20 }) });
  if (runs.isLoading) return <div className="h-32 animate-pulse rounded-2xl bg-accent/[0.04]" aria-busy="true" aria-label="Loading" />;
  if (runs.isError) return <ErrorState onRetry={() => runs.refetch()} />;
  const items = runs.data?.runs ?? [];
  if (!items.length) return <p className="text-sm text-fg-muted"><UiText>Nothing yet. What each rule does shows here, one by one.</UiText></p>;
  return (
    <ul className="ui-card divide-y divide-line-subtle overflow-hidden">
      {items.map((r) => (
        <li key={r.id} className="px-4 py-3 sm:px-5">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            <Link href={(r.orderId ? `/admin/orders/${r.orderId}` : taskSubjectHref(r)) ?? "#"} className="font-medium tabular-nums text-fg hover:underline">
              {r.orderNumber ?? r.subjectLabel}
            </Link>
            <span className="text-fg-muted">· {r.rule.name}</span>
            {r.outcome !== "DONE" && <Badge variant={r.outcome === "FAILED" ? "danger" : "warning"}><UiText>{r.outcome === "FAILED" ? "Didn't run" : "Partly"}</UiText></Badge>}
            <span className="ml-auto text-xs text-fg-subtle">{formatStoreDateTime(r.createdAt)}</span>
          </p>
          <p className="mt-0.5 text-sm text-fg-muted"><UiText>{r.detail.join(" · ")}</UiText></p>
        </li>
      ))}
    </ul>
  );
}

/** Settings › Rules (ERP redesign 2026-12-17): "when an order comes in, do this for me" — tasks, who calls, holds,
 * notes, bell alerts. Never courier booking, prices or cancelling. */
export default function RulesPage() {
  const t = useUiWords();
  const queryClient = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: rulesKey, queryFn: api.listRules });
  const people = useQuery({ queryKey: ["task-people"], queryFn: getTaskPeople, staleTime: 5 * 60_000 });
  const names = useMemo(() => new Map((people.data ?? []).map((p) => [p.id, p.name])), [people.data]);
  const ownTags = useOwnTags();
  const tagNames = useMemo(() => new Map(ownTags.map((t) => [t.id, t.name])), [ownTags]);
  const [editing, setEditing] = useState<Draft | null>(null);
  const rules = data?.rules ?? [];

  const toggle = useMutation({
    mutationFn: (r: Rule) => api.updateRule(r.id, { enabled: !r.enabled }),
    onMutate: async (r) => {
      await queryClient.cancelQueries({ queryKey: rulesKey });
      const before = queryClient.getQueryData<{ rules: Rule[] }>(rulesKey);
      queryClient.setQueryData<{ rules: Rule[] }>(rulesKey, (cur) => cur && { rules: cur.rules.map((x) => (x.id === r.id ? { ...x, enabled: !x.enabled } : x)) });
      return { before };
    },
    onError: (err, _r, ctx) => {
      if (ctx?.before) queryClient.setQueryData(rulesKey, ctx.before);
      toast.error(describeApiError(err, "Couldn't change the rule"));
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: rulesKey }),
  });

  const open = (input: RuleInput, id: string | null = null) => setEditing({ ...input, id, enabled: input.enabled ?? true });

  return (
    <ListPage
      title="Rules"
      description="When an order comes in or waits too long, a product runs low, or someone leaves without ordering, the store does the routine step for you."
      action={
        <Button onClick={() => open({ name: "", trigger: "PLACED", conditions: {}, actions: [blankAction("task")] })}>
          <Plus size={16} aria-hidden="true" /> New rule
        </Button>
      }
    >
      {isError && !data && <ErrorState onRetry={() => refetch()} />}
      {isLoading && !data && <div className="h-48 animate-pulse rounded-2xl bg-accent/[0.04]" aria-busy="true" aria-label="Loading" />}

      {data && rules.length === 0 && <EmptyState icon={Workflow} title="No rules yet" description="Start from one of these, or make your own." />}

      {rules.length > 0 && (
        <ul data-testid="rule-list" className="ui-card divide-y divide-line-subtle overflow-hidden">
          {rules.map((r) => (
            <li key={r.id} className="flex items-center gap-3 px-4 py-4 sm:gap-4 sm:px-5">
              <button
                type="button"
                onClick={() => open(r, r.id)}
                className="flex min-w-0 flex-1 items-center gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
              >
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-base font-medium text-fg">
                    {r.name}
                    {!r.enabled && <Badge><UiText>Off</UiText></Badge>}
                  </span>
                  <span className="mt-0.5 block text-sm text-fg-muted">
                    <WhenText r={r} /> · {listWords(t, r.summary)} → {r.actions.map((a) => actionText(a, names, tagNames, t)).join(", ")}
                  </span>
                  <span className="mt-0.5 block text-xs text-fg-subtle"><UiText>{r.runCount === 0 ? "Hasn't run yet" : `Ran ${r.runCount} time${r.runCount > 1 ? "s" : ""}`}</UiText></span>
                </span>
                <ChevronRight size={16} className="shrink-0 text-fg-subtle" aria-hidden="true" />
              </button>
              <Switch checked={r.enabled} onChange={() => toggle.mutate(r)} aria-label={`${r.name} on`} />
            </li>
          ))}
        </ul>
      )}

      {data && (
        <section className="mt-8" aria-labelledby="rule-starters">
          <h2 id="rule-starters" className="ui-subheading mb-3">
            <UiText>Start from</UiText>
          </h2>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {STARTERS.map((s) => (
              <li key={s.label}>
                <button
                  type="button"
                  onClick={() => open(s.input)}
                  className="ui-card flex h-full w-full flex-col items-start gap-1 p-4 text-left transition-colors duration-fast hover:bg-accent/[0.02] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                >
                  <span className="text-sm font-medium text-fg"><UiText>{s.label}</UiText></span>
                  <span className="text-sm text-fg-muted"><UiText>{s.hint}</UiText></span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mt-8" aria-labelledby="rule-log">
        <h2 id="rule-log" className="ui-subheading mb-3">
          <UiText>What rules did</UiText>
        </h2>
        <RecentRuns />
      </section>

      {data && <RuleHistory rules={data.rules} />}

      <Drawer open={!!editing} onClose={() => setEditing(null)} title={editing?.id ? editing.name || "Rule" : "New rule"}>
        {editing && <RuleEditor key={editing.id ?? `new-${editing.name}`} draft={editing} onClose={() => setEditing(null)} />}
      </Drawer>
    </ListPage>
  );
}
