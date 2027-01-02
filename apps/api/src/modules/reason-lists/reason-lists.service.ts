import { Prisma } from "@prisma/client";
import { REASON_LISTS, mergeReasonList, readReasonList, reasonWords, type ReasonListKey, type ReasonLists, type StaffReason, type UpdateReasonListInput } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { diffConfig, getConfigRevision, recordConfigRevision } from "../../domain/config/config-revisions";
import { AppError } from "../../lib/app-error";

/** Settings › Reasons (docs/REASON_LISTS.md): the reasons staff pick from, per list. No row = the built-in list. */

type Actor = { adminId: string | null; restoredFromId?: string | null };

/** What the history keeps: the list in order, without the words it used to have. */
const snapshot = (items: readonly StaffReason[]) => ({ items: items.map(({ id, label, meaning, hidden }) => ({ id, label, meaning, hidden })) });

export async function getReasonLists(): Promise<ReasonLists> {
  const rows = new Map((await prisma.reasonList.findMany()).map((r) => [r.list, r]));
  return Object.fromEntries(
    REASON_LISTS.map((list) => [list, { items: readReasonList(list, rows.get(list)?.items), version: rows.get(list)?.updatedAt.toISOString() ?? null }]),
  ) as ReasonLists;
}

/** What a picked reason counts as, and the store's own words for it (null: the built-in words). An id the list doesn't
 * have falls back to the meaning sent with it, so a page opened before a change still saves. */
export async function pickReason(list: "hold" | "lead", reasonId: string | undefined, fallback: string): Promise<{ meaning: string; label: string | null }> {
  const row = await prisma.reasonList.findUnique({ where: { list } });
  const found = readReasonList(list, row?.items).find((r) => r.id === (reasonId ?? fallback));
  return found?.meaning ? { meaning: found.meaning, label: reasonWords(list, found) } : { meaning: fallback, label: null };
}

/** How often each of the store's own words comes up, most first. */
export function countWords(labels: ReadonlyArray<string | null>): Array<{ label: string; count: number }> {
  const counts = new Map<string, number>();
  for (const label of labels) if (label) counts.set(label, (counts.get(label) ?? 0) + 1);
  return [...counts.entries()].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

export async function updateReasonList(list: ReasonListKey, input: UpdateReasonListInput, actor: Actor): Promise<ReasonLists> {
  const stale = () => new AppError(409, "Someone else changed this list. Reload to see it, then make your change again", { code: "REASONS_CHANGED" });
  try {
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "ReasonList" WHERE list = ${list} FOR UPDATE`;
      const row = await tx.reasonList.findUnique({ where: { list } });
      if ((row?.updatedAt.toISOString() ?? null) !== input.version) throw stale();
      const current = readReasonList(list, row?.items);
      const merged = mergeReasonList(list, current, input.items);
      if ("problem" in merged) throw AppError.badRequest(merged.problem, { code: "REASONS_INVALID" });
      const changes = diffConfig(snapshot(current), snapshot(merged.items), ["items"]);
      if (changes.length === 0) return;
      const items = merged.items as unknown as Prisma.InputJsonValue;
      if (row) await tx.reasonList.update({ where: { list }, data: { items } });
      else await tx.reasonList.create({ data: { list, items } });
      await recordConfigRevision(tx, { scope: "reason-lists", entityId: list, changes, adminId: actor.adminId, restoredFromId: actor.restoredFromId ?? null });
    });
  } catch (err) {
    // Two first saves at the same moment: the second one meets the row the first just made.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") throw stale();
    throw err;
  }
  return getReasonLists();
}

/** Puts a list back as it was before one change. Reasons added since stay, hidden. */
export async function restoreReasonListRevision(id: string, adminId: string): Promise<ReasonLists> {
  const rev = await getConfigRevision(id);
  const list = REASON_LISTS.find((l) => l === rev?.entityId);
  if (!rev || rev.scope !== "reason-lists" || !list) throw AppError.notFound("That change no longer exists");
  const before = rev.changes.find((c) => c.field === "items")?.before as unknown as UpdateReasonListInput["items"];
  const { version } = (await getReasonLists())[list];
  return updateReasonList(list, { items: before, version }, { adminId, restoredFromId: id });
}
