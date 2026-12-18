/**
 * Making a count session final (owner or manager): every counted line is booked through the stock hub count
 * (count.service recordCounts — the loss approval over the limit, the books), at most 500 lines a chunk.
 *
 * What makes it safe to retry, and never stuck:
 * - The sheet is checked first (a shortfall needs a reason; a gain can't carry a loss reason; damaged pieces explain a
 *   shortfall only up to their number), so a sheet the count would refuse is refused before anything is booked.
 * - Nothing is saved before a chunk is booked, except the chunk being booked (`pending`): if its booking had begun (its
 *   stock hub entry exists) the retry resumes it with the very same input; if not, it is planned afresh from the sheet as
 *   it stands — so fixing a reason and pressing Final again works.
 * - The count date is fixed by the first booked chunk and reused, so a retry the next day doesn't change the input.
 * - The session is FINALIZING while it runs: taps and cancelling are refused (the row lock waits for taps in flight).
 *
 * Time: each line is carried from what the books expected when it was counted to what they expect now (parcels handed
 * over, goods received since), so a draft left open for hours books the true difference.
 */
import {
  type CountSessionResultLine,
  type StockCountReason,
  type StockCountsInput,
} from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import type { FinanceActor } from "../finance/finance-audit";
import { businessToday, getFinanceContext } from "../finance/finance-context";
import { financeError } from "../finance/finance-values";
import { recordCounts } from "./count.service";
import { assertNotGoodsIn } from "./goods-in.service";
import { findEntry, variantLabel } from "./hub-entry";
import { FINALIZING_STALE_MS, expectedNow, readResult, resultJson, type SessionResult } from "./count-session-shared";

const LINES_PER_CHUNK = 500;
const LOSS_REASONS = new Set<StockCountReason>(["DAMAGED", "LOST", "SAMPLE"]);

interface PlannedLine {
  variantId: string;
  name: string;
  /** What is on the shelf, carried to now. */
  counted: number;
  /** counted − what the books expect now (= good − expected when counted). */
  difference: number;
  reason: StockCountReason | null;
  note: string | null;
}

type Admin = FinanceActor & { type: "ADMIN" };

export async function finalizeCountSession(id: string, actor: Admin): Promise<CountSessionResultLine[]> {
  if (!actor.permissions.includes("inventory.count_finalize")) throw financeError(403, "COUNT_FINALIZE_FORBIDDEN", "The owner or a manager makes a count final");
  const session = await prisma.stockCountSession.findUnique({ where: { id }, select: { status: true, kind: true, result: true } });
  if (!session) throw financeError(404, "COUNT_SESSION_NOT_FOUND", "Count not found");
  assertNotGoodsIn(session.kind);
  if (session.status === "FINAL") return readResult(session.result).lines ?? [];
  if (session.status === "CANCELLED") throw financeError(409, "COUNT_SESSION_CLOSED", "This count was cancelled");

  await claim(id);
  let state = readResult(session.result);
  try {
    const { business } = await getFinanceContext();
    state = { ...state, date: state.date ?? businessToday(business), booked: state.booked ?? [] };

    // A chunk whose booking had begun is finished with the same input; one that never started is planned again.
    if (state.pending) {
      const started = await findEntry(business.id, "COUNT", state.pending.key);
      if (started) state = await book(id, state, state.pending, actor);
      else state = await save(id, { ...state, pending: null });
    }

    const bookedIds = new Set(state.booked!.flatMap((b) => b.lines.map((l) => l.variantId)));
    const plan = await planRemaining(id, session.kind, bookedIds, state.booked!.length === 0);
    for (let i = 0; i < plan.length; i += LINES_PER_CHUNK) {
      const chunk = plan.slice(i, i + LINES_PER_CHUNK);
      const input: StockCountsInput = {
        date: state.date,
        // A full count that fits one chunk is recorded as one, so the stock page's "last full count" moves.
        ...(session.kind === "FULL" && plan.length <= LINES_PER_CHUNK && state.booked!.length === 0 ? { fullCount: true } : {}),
        lines: chunk.map((p) => ({ variantId: p.variantId, counted: p.counted, reason: p.reason, note: p.note ?? undefined })),
      };
      const pending = { key: `count-session:${id}:${state.booked!.length}`, input, names: Object.fromEntries(chunk.map((p) => [p.variantId, p.name])) };
      state = await save(id, { ...state, pending });
      state = await book(id, state, pending, actor);
    }

    const lines = state.booked!.flatMap((b) => b.lines);
    await prisma.stockCountSession.update({
      where: { id },
      data: { status: "FINAL", finalizedById: actor.adminId, finalizedAt: new Date(), result: resultJson({ date: state.date, booked: state.booked, pending: null, lines }) },
    });
    return lines;
  } catch (err) {
    // Back to a draft: counting and fixing go on; what was booked stays booked and is skipped next time.
    await prisma.stockCountSession.update({ where: { id }, data: { status: "DRAFT", result: resultJson(state) } });
    throw err;
  }
}

/** DRAFT (or a final that stopped long ago) → FINALIZING, exclusively: waits for taps in flight, refuses a second final. */
async function claim(id: string): Promise<void> {
  const { count } = await prisma.stockCountSession.updateMany({
    where: { id, OR: [{ status: "DRAFT" }, { status: "FINALIZING", updatedAt: { lt: new Date(Date.now() - FINALIZING_STALE_MS) } }] },
    data: { status: "FINALIZING" },
  });
  if (!count) throw financeError(409, "COUNT_SESSION_BUSY", "This count is being made final right now — wait a moment");
}

async function save(id: string, state: SessionResult): Promise<SessionResult> {
  await prisma.stockCountSession.update({ where: { id }, data: { result: resultJson(state) } });
  return state;
}

/** Books one chunk (resumable under its key) and records it as booked. A full count's sheet check is the hub's: when it
 * finds the catalogue grew since the count started, the chunk is booked as an ordinary count. */
async function book(id: string, state: SessionResult, pending: NonNullable<SessionResult["pending"]>, actor: Admin): Promise<SessionResult> {
  let input = pending.input;
  let r;
  try {
    r = await recordCounts(input, actor, pending.key);
  } catch (err) {
    const code = (err as { details?: { code?: string } }).details?.code ?? (err as { code?: string }).code;
    if (!input.fullCount || code !== "COUNT_NOT_FULL") throw err;
    input = { ...input, fullCount: undefined };
    await save(id, { ...state, pending: { ...pending, input } });
    r = await recordCounts(input, actor, pending.key);
  }
  const lines: CountSessionResultLine[] = r.lines.map((l) => ({
    variantId: l.variantId,
    name: pending.names[l.variantId] ?? "",
    expected: l.expected,
    counted: l.counted,
    difference: l.difference,
    outcome: l.pendingApprovalId ? "WAITING" : l.difference ? "BOOKED" : "NONE",
  }));
  return save(id, { ...state, booked: [...(state.booked ?? []), { key: pending.key, lines }], pending: null });
}

/** The counted lines not booked yet, carried to now and checked — refused as a whole while any needs a fix. */
async function planRemaining(id: string, kind: string, booked: Set<string>, first: boolean): Promise<PlannedLine[]> {
  const lines = await prisma.stockCountSessionLine.findMany({
    where: { sessionId: id },
    include: { variant: { select: { size: true, color: true, product: { select: { name: true } } } } },
  });
  if (kind === "FULL" && first) {
    const uncounted = lines.filter((l) => !l.counted);
    if (uncounted.length) {
      throw financeError(400, "COUNT_NOT_FINISHED", `${uncounted.length} item${uncounted.length === 1 ? " is" : "s are"} not counted yet — a full count has every item (enter 0 for none)`, {
        missing: uncounted.slice(0, 20).map((l) => variantLabel(l.variant)),
      });
    }
  }
  const todo = lines.filter((l) => l.counted && !booked.has(l.variantId));
  if (!todo.length && first) throw financeError(400, "COUNT_NOTHING_COUNTED", "Nothing is counted yet");
  const now = await expectedNow(prisma, todo.map((l) => l.variantId));

  const plan = todo.map((l): PlannedLine => {
    const expectedNowFor = now.get(l.variantId)?.expected ?? 0;
    const expectedThen = l.expectedAtCount ?? expectedNowFor;
    const difference = l.good - expectedThen;
    // Damaged pieces explain a shortfall by themselves only when they cover all of it; a bigger one needs a reason.
    const reason = (l.reason as StockCountReason | null) ?? (difference < 0 && -difference <= l.damaged ? "DAMAGED" : null);
    const note = [l.note, l.damaged > 0 ? `${l.damaged} damaged on the shelf` : null, l.location ? `at ${l.location}` : null].filter(Boolean).join(" · ");
    return { variantId: l.variantId, name: variantLabel(l.variant), counted: Math.max(0, l.good + (expectedNowFor - expectedThen)), difference, reason, note: note || null };
  });

  const needsReason = plan.filter((p) => p.difference < 0 && !p.reason);
  const wrongReason = plan.filter((p) => p.difference > 0 && p.reason && LOSS_REASONS.has(p.reason));
  if (needsReason.length || wrongReason.length) {
    const list = (ps: PlannedLine[]) => `${ps.slice(0, 6).map((p) => p.name).join(", ")}${ps.length > 6 ? ` and ${ps.length - 6} more` : ""}`;
    const parts = [needsReason.length ? `say why these are short: ${list(needsReason)}` : null, wrongReason.length ? `these are over the books, so the reason is Found or Miscounted: ${list(wrongReason)}` : null].filter(Boolean);
    const message = parts.join("; ");
    throw financeError(400, "COUNT_REASON", message.charAt(0).toUpperCase() + message.slice(1), { variantIds: [...needsReason, ...wrongReason].map((p) => p.variantId) });
  }
  return plan;
}
