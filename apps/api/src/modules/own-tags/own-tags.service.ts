import { createHash } from "node:crypto";
import {
  mergeOwnTags,
  offeredOwnTags,
  type ApplyOwnTagsInput,
  type OwnTag,
  type OwnTagChip,
  type OwnTagColour,
  type OwnTagList,
  type OwnTagUse,
  type TaggedKind,
  type UpdateOwnTagsInput,
} from "@clothing-brand/shared";
import type { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { diffConfig, getConfigRevision, recordConfigRevision } from "../../domain/config/config-revisions";
import { AppError } from "../../lib/app-error";

/** Settings › Tags (docs/OWN_TAGS.md): the store's own tags, and which orders and customers carry them. */

type Actor = { adminId: string | null; restoredFromId?: string | null };

async function readTags(db: Pick<Prisma.TransactionClient, "ownTag">): Promise<OwnTag[]> {
  const rows = await db.ownTag.findMany({ orderBy: [{ position: "asc" }, { id: "asc" }] });
  return rows.map((r) => ({ id: r.id, name: r.name, colour: r.colour as OwnTagColour, usedOn: r.usedOn as OwnTagUse, hidden: r.hidden }));
}

const versionOf = (tags: readonly OwnTag[]) => createHash("sha256").update(JSON.stringify(tags)).digest("hex").slice(0, 16);
const asList = (tags: OwnTag[]): OwnTagList => ({ tags, version: versionOf(tags) });

export async function getOwnTags(): Promise<OwnTagList> {
  return asList(await readTags(prisma));
}

export async function updateOwnTags(input: UpdateOwnTagsInput, actor: Actor): Promise<OwnTagList> {
  return prisma.$transaction(async (tx) => {
    // One save at a time: the version check below then sees every earlier save.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('own-tags'))`;
    const current = await readTags(tx);
    if (versionOf(current) !== input.version) {
      throw new AppError(409, "Someone else changed the tags. Reload to see them, then make your change again", { code: "TAGS_CHANGED" });
    }
    const merged = mergeOwnTags(current, input.tags);
    if ("problem" in merged) throw AppError.badRequest(merged.problem, { code: "TAGS_INVALID" });
    const changes = diffConfig({ tags: current }, { tags: merged.tags }, ["tags"]);
    if (changes.length === 0) return asList(current);
    for (const [position, { id, name, colour, usedOn, hidden }] of merged.tags.entries()) {
      const data = { name, colour, usedOn, hidden, position };
      await tx.ownTag.upsert({ where: { id }, create: { id, ...data }, update: data });
    }
    await recordConfigRevision(tx, { scope: "own-tags", changes, adminId: actor.adminId, restoredFromId: actor.restoredFromId ?? null });
    return asList(await readTags(tx));
  });
}

/** Puts the list back as it was before one change. Tags added since stay, switched off. */
export async function restoreOwnTagsRevision(id: string, adminId: string): Promise<OwnTagList> {
  const rev = await getConfigRevision(id);
  if (!rev || rev.scope !== "own-tags") throw AppError.notFound("That change no longer exists");
  const before = rev.changes.find((c) => c.field === "tags")?.before as unknown as OwnTag[];
  return updateOwnTags({ tags: before, version: (await getOwnTags()).version }, { adminId, restoredFromId: id });
}

/** Adds and removes tags on many orders or customers at once. Returns how many rows actually changed. */
export async function applyOwnTags(kind: TaggedKind, input: ApplyOwnTagsInput, adminId: string): Promise<{ changed: number }> {
  const ids = [...new Set(input.ids)];
  const offered = new Set(offeredOwnTags(await readTags(prisma), kind).map((t) => t.id));
  if (input.add.some((id) => !offered.has(id))) throw AppError.badRequest("That tag is no longer offered. Reload to see the current tags", { code: "TAG_NOT_OFFERED" });
  const pairs = (rows: Array<{ id: string }>) => rows.flatMap((r) => input.add.map((tagId) => ({ id: r.id, tagId })));
  return prisma.$transaction(async (tx) => {
    if (kind === "orders") {
      const rows = pairs(input.add.length ? await tx.order.findMany({ where: { id: { in: ids } }, select: { id: true } }) : []);
      const added = await tx.orderOwnTag.createMany({ data: rows.map(({ id, tagId }) => ({ orderId: id, tagId, addedById: adminId })), skipDuplicates: true });
      const removed = input.remove.length ? await tx.orderOwnTag.deleteMany({ where: { orderId: { in: ids }, tagId: { in: input.remove } } }) : { count: 0 };
      return { changed: added.count + removed.count };
    }
    const rows = pairs(input.add.length ? await tx.customer.findMany({ where: { id: { in: ids } }, select: { id: true } }) : []);
    const added = await tx.customerOwnTag.createMany({ data: rows.map(({ id, tagId }) => ({ customerId: id, tagId, addedById: adminId })), skipDuplicates: true });
    const removed = input.remove.length ? await tx.customerOwnTag.deleteMany({ where: { customerId: { in: ids }, tagId: { in: input.remove } } }) : { count: 0 };
    return { changed: added.count + removed.count };
  });
}

const CHIP = { tag: { select: { id: true, name: true, colour: true } } } as const;
const IN_ORDER = { tag: { position: "asc" } } as const;

function grouped(rows: Array<{ owner: string; tag: { id: string; name: string; colour: string } }>): Map<string, OwnTagChip[]> {
  const out = new Map<string, OwnTagChip[]>();
  for (const { owner, tag } of rows) out.set(owner, [...(out.get(owner) ?? []), tag as OwnTagChip]);
  return out;
}

/** Each order's tags, in the list's order. Staff pages only: a customer never sees them. */
export async function ownTagsOfOrders(ids: string[]): Promise<Map<string, OwnTagChip[]>> {
  if (!ids.length) return new Map();
  const rows = await prisma.orderOwnTag.findMany({ where: { orderId: { in: ids } }, orderBy: IN_ORDER, select: { orderId: true, ...CHIP } });
  return grouped(rows.map((r) => ({ owner: r.orderId, tag: r.tag })));
}

export async function ownTagsOfCustomers(ids: string[]): Promise<Map<string, OwnTagChip[]>> {
  if (!ids.length) return new Map();
  const rows = await prisma.customerOwnTag.findMany({ where: { customerId: { in: ids } }, orderBy: IN_ORDER, select: { customerId: true, ...CHIP } });
  return grouped(rows.map((r) => ({ owner: r.customerId, tag: r.tag })));
}
