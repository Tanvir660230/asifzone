/**
 * What the count-session modules share (count-session.service — drafts and counting; count-session-final — making a count
 * final; cycle-count — what is due): the viewer, the items a count may hold, what the books expect now, a session's
 * stored result, and the draft lock.
 */
import type { Prisma } from "@prisma/client";
import type { CountSessionResultLine, Permission, StockCountsInput } from "@clothing-brand/shared";
import { prisma, type Db } from "../../config/prisma";
import { can } from "../auth/authorization";
import { financeError } from "../finance/finance-values";
import { expectedOnShelf, reservedNotDispatched } from "./count.service";

export interface CountViewer {
  adminId: string;
  permissions: readonly Permission[];
}

/** Staff without inventory.count_finalize count blind: they never receive what the books expect. */
export const seesExpected = (viewer: Pick<CountViewer, "permissions">, blind: boolean) => !blind || can(viewer, "inventory.count_finalize");

/** Items a count may hold: stock-tracked, product not deleted. */
export const countableWhere: Prisma.ProductVariantWhereInput = { product: { deletedAt: null, trackInventory: true } };

export interface ExpectedFigures {
  /** What should be on the shelf: stock + units on orders not handed to the courier yet. */
  expected: number;
  /** Units still on the shelf in parcels waiting to leave. */
  reserved: number;
}

/** What the books expect on the shelf right now, per variant. */
export async function expectedNow(db: Db, variantIds: string[]): Promise<Map<string, ExpectedFigures>> {
  if (!variantIds.length) return new Map();
  const [variants, reserved] = await Promise.all([
    db.productVariant.findMany({ where: { id: { in: variantIds } }, select: { id: true, stock: true } }),
    reservedNotDispatched(db, variantIds),
  ]);
  return new Map(
    variants.map((v) => {
      const r = reserved.get(v.id) ?? 0;
      return [v.id, { expected: expectedOnShelf(v.stock, r), reserved: r }];
    }),
  );
}

/**
 * The session's `result` column. While a final is under way it holds the count date and each booked chunk (so a retry
 * the next day books with the same date, and never books a chunk twice) and the chunk being booked; once FINAL, `lines`
 * is the outcome shown on the count.
 */
export interface SessionResult {
  date?: string;
  booked?: Array<{ key: string; lines: CountSessionResultLine[] }>;
  pending?: { key: string; input: StockCountsInput; names: Record<string, string> } | null;
  lines?: CountSessionResultLine[];
}

export const readResult = (json: Prisma.JsonValue | null): SessionResult => (json && typeof json === "object" && !Array.isArray(json) ? (json as unknown as SessionResult) : {});
export const resultJson = (r: SessionResult) => r as unknown as Prisma.InputJsonValue;

/** A final under way that stopped (a crash, a closed connection) is taken over after this long. */
export const FINALIZING_STALE_MS = 10 * 60_000;

/** Why a session takes no change: FINALIZING is temporary (the phone keeps its taps and tries again), the rest are not. */
function closed(status: string) {
  if (status === "FINALIZING") return financeError(409, "COUNT_SESSION_FINALIZING", "This count is being made final right now — your taps are kept and go in if it stays open");
  return financeError(409, "COUNT_SESSION_CLOSED", status === "FINAL" ? "This count is final — start a correction to change it" : "This count was cancelled");
}

/** Refuses anything but a draft (outside a transaction: renaming, adding lines, notes). */
export async function assertDraft(id: string): Promise<void> {
  const s = await prisma.stockCountSession.findUnique({ where: { id }, select: { status: true } });
  if (!s) throw financeError(404, "COUNT_SESSION_NOT_FOUND", "Count not found");
  if (s.status !== "DRAFT") throw closed(s.status);
}

/**
 * Inside a transaction: the session is a draft and stays one until this transaction ends (a shared row lock — making it
 * final takes the row exclusively, so it waits for taps in flight and taps after it are refused, never lost).
 */
export async function lockDraft(tx: Prisma.TransactionClient, id: string): Promise<void> {
  const [row] = await tx.$queryRaw<Array<{ status: string }>>`SELECT "status" FROM "StockCountSession" WHERE "id" = ${id} FOR SHARE`;
  if (!row) throw financeError(404, "COUNT_SESSION_NOT_FOUND", "Count not found");
  if (row.status !== "DRAFT") throw closed(row.status);
}
