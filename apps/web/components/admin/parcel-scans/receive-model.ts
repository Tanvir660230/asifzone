import { type ParcelLineView, type ParcelMoneyReason, type ParcelResolveResult, type ParcelView, type ReceiveParcelInput } from "@clothing-brand/shared";
import { type CameInstead } from "./came-instead-picker";

/** One line's entries. `instead`: the shop items named as what came back for the `wrong` units. */
export type Counts = { kept: number; good: number; damaged: number; missing: number; wrong: number; other: number; note: string; instead: CameInstead[] };

export const EMPTY: Counts = { kept: 0, good: 0, damaged: 0, missing: 0, wrong: 0, other: 0, note: "", instead: [] };

export const FINDINGS = [
  { key: "good", label: "Good", hint: "Back on the shelf" },
  { key: "damaged", label: "Damaged", hint: "Written off" },
  { key: "missing", label: "Missing", hint: "Stays waiting" },
  { key: "wrong", label: "Wrong item", hint: "Stays waiting" },
  { key: "other", label: "Other", hint: "Stays waiting" },
] as const;

export type Feedback = { tone: "ok" | "warn" | "error" | "busy"; text: string } | null;

export type View =
  | { kind: "idle" }
  | { kind: "loading"; code: string }
  | { kind: "candidates"; result: ParcelResolveResult }
  | { kind: "unknown"; result: ParcelResolveResult }
  | { kind: "parcel"; parcel: ParcelView; code: string | null; matchedBy: ParcelResolveResult["matchedBy"] };

const decides = (p: ParcelView) => p.receive.mode === "DECIDE_OUTCOME" || p.receive.mode === "RECONCILE";

/** The courier handed over at least one item's price for a parcel that is being decided: more than a refused parcel's
 * delivery charge, so the customer most likely kept something. The figure the payout (or Steadfast) gives; null when the
 * viewer can't see money or there is none. */
export function keptLikely(p: ParcelView): number | null {
  if (!decides(p) || !p.money || !p.lines.length) return null;
  const collected = p.money.paidOut ?? p.money.courierReported;
  if (collected === null || collected <= 0) return null;
  return collected >= Math.min(...p.lines.map((l) => l.unitPrice)) ? collected : null;
}

/** The most units of a line this receipt can account for. */
export function capOf(l: ParcelLineView, c: Counts, parcel: ParcelView) {
  return decides(parcel) ? Math.max(0, l.ordered - l.received - c.kept) : l.awaiting;
}

/** Good units of an item counted on the shelf after this parcel was scanned back (the server refuses them unanswered). */
export function countedGood(parcel: ParcelView, form: FormState) {
  return (parcel.countedSince?.orderItemIds ?? []).reduce((n, id) => n + (form.lines[id]?.good ?? 0), 0);
}

export function validate(parcel: ParcelView, form: FormState) {
  const fail = (problem: string) => ({ ok: false as const, problem, money: null, notDelivered: null, expected: parcel.money?.expectedCod ?? 0 });
  const expected = parcel.money?.expectedCod ?? 0;
  if (parcel.receive.mode === "NOTHING") return { ok: false as const, problem: null, money: null, notDelivered: null, expected };
  let notDelivered: ReceiveParcelInput["notDelivered"] | null = null;
  if (parcel.receive.mode === "NOT_DELIVERED") {
    if (!parcel.receive.notDelivered?.canConfirm) return fail("Only the owner or a manager can mark a delivered parcel not delivered — ask one of them.");
    const collected = Number(form.notDelivered.collected);
    if (form.notDelivered.collected.trim() === "" || !Number.isFinite(collected) || collected < 0) return fail("Enter what the rider collected — 0 if nothing.");
    const note = [form.notDelivered.reason, form.notDelivered.note.trim()].filter(Boolean).join(" — ");
    if (note.length < 3) return fail("Say why the parcel is back.");
    notDelivered = { collected, note };
  }
  if (parcel.receive.mode === "DECIDE_OUTCOME" && !form.outcome) return fail("Choose whether the customer kept anything.");
  let accounted = 0;
  let kept = 0;
  for (const l of parcel.lines) {
    const c = form.lines[l.orderItemId] ?? EMPTY;
    const used = c.good + c.damaged + c.missing + c.wrong + c.other;
    if (used > capOf(l, c, parcel)) return fail(`${l.name}: more than can come back.`);
    if (c.instead.reduce((n, x) => n + x.quantity, 0) > c.wrong) return fail(`${l.name}: more items are named than came back wrong.`);
    accounted += used;
    kept += c.kept;
  }
  if (form.outcome === "PARTIAL" && parcel.receive.mode === "DECIDE_OUTCOME" && kept === 0) return fail("Say what the customer kept, or choose “Kept nothing”.");
  if (countedGood(parcel, form) > 0 && form.alreadyCounted === null) return fail("Say whether your stock count included this parcel.");
  if (accounted === 0) return fail("Count what came back — good, damaged, missing, wrong or other.");
  let money: ReceiveParcelInput["money"] | null = null;
  if (form.money.actual.trim() !== "") {
    const actual = Number(form.money.actual);
    if (!Number.isFinite(actual) || actual < 0) return fail("Enter the amount the courier handed over, or leave it empty.");
    const charge = form.money.charge.trim() === "" ? null : Number(form.money.charge);
    if (charge !== null && (!Number.isFinite(charge) || charge < 0)) return fail("Enter the courier charge as a number, or leave it empty.");
    if (actual !== expected && !form.money.reason) return fail("The amount differs from the expected COD — choose a reason.");
    money = { actualCollected: actual, courierCharge: charge, reason: form.money.reason || null, note: form.money.note.trim() || null };
  }
  return { ok: true as const, problem: null, money: notDelivered ? null : money, notDelivered, expected };
}

export function summarise(lines: Array<{ good?: number; damaged?: number; missing?: number; wrong?: number; other?: number; kept?: number }>) {
  const sum = (k: "good" | "damaged" | "missing" | "wrong" | "other" | "kept") => lines.reduce((s, l) => s + (l[k] ?? 0), 0);
  return [
    sum("kept") ? `${sum("kept")} kept` : "",
    `${sum("good")} good`,
    sum("damaged") ? `${sum("damaged")} damaged` : "",
    sum("missing") ? `${sum("missing")} missing` : "",
    sum("wrong") ? `${sum("wrong")} wrong` : "",
    sum("other") ? `${sum("other")} other` : "",
  ]
    .filter(Boolean)
    .join(", ");
}

export type FormState = {
  outcome: "FULL_RETURN" | "PARTIAL" | null;
  lines: Record<string, Counts>;
  /** The answer to `parcel.countedSince`; null until the person says. */
  alreadyCounted: boolean | null;
  money: { actual: string; charge: string; reason: ParcelMoneyReason | ""; note: string };
  /** NOT_DELIVERED: what the rider collected (prefilled from Steadfast) and why the parcel is back. */
  notDelivered: { collected: string; reason: string; note: string };
  note: string;
};

/** A fresh form for a parcel just opened. Money that pays for an item starts on "kept some", so the person says which
 * one instead of receiving it all back. */
export function emptyForm(parcel: ParcelView | null): FormState {
  return {
    outcome: parcel && keptLikely(parcel) !== null ? "PARTIAL" : null,
    lines: Object.fromEntries((parcel?.lines ?? []).map((l) => [l.orderItemId, { ...EMPTY }])),
    alreadyCounted: null,
    money: { actual: "", charge: "", reason: "", note: "" },
    notDelivered: { collected: String(parcel?.receive.notDelivered?.collected ?? 0), reason: "", note: "" },
    note: "",
  };
}

/** Why a parcel marked delivered is back — one tap; a few words more are optional. */
export const NOT_DELIVERED_REASONS = ["Customer refused at the door", "Rider set the COD to 0", "Customer couldn't be reached", "Wrong or incomplete address"] as const;
