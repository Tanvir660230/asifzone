import { createHash } from "node:crypto";
import {
  mergeOwnFields,
  ownFieldText,
  parseOwnFieldValue,
  readNewOrderFields,
  readOwnFieldFilter,
  type InvoiceField,
  type OwnField,
  type OwnFieldChoice,
  type OwnFieldList,
  type OwnFieldNewOrder,
  type OwnFieldPlace,
  type OwnFieldShown,
  type OwnFieldType,
  type OwnFieldValuesInput,
  type UpdateOwnFieldsInput,
} from "@clothing-brand/shared";
import { Prisma } from "@prisma/client";
import { prisma } from "../../config/prisma";
import { diffConfig, getConfigRevision, recordConfigRevision } from "../../domain/config/config-revisions";
import { AppError } from "../../lib/app-error";

/** Settings › Your fields (docs/OWN_FIELDS.md): the store's own fields, and what orders, customers, suppliers and employees hold in them. */

type Actor = { adminId: string | null; restoredFromId?: string | null };

async function readFields(db: Pick<Prisma.TransactionClient, "ownField">): Promise<OwnField[]> {
  const rows = await db.ownField.findMany({ orderBy: [{ position: "asc" }, { id: "asc" }] });
  return rows.map((r) => ({
    id: r.id, name: r.name, type: r.type as OwnFieldType, place: r.place as OwnFieldPlace,
    // Rebuilt key by key: Postgres returns JSON keys in its own order, and the version is a hash of the text.
    choices: (r.choices as unknown as OwnFieldChoice[]).map((c) => ({ id: c.id, label: c.label, hidden: c.hidden })),
    inList: r.inList, newOrder: r.newOrder as OwnFieldNewOrder, onPacking: r.onPacking, onInvoice: r.onInvoice, hidden: r.hidden,
  }));
}

const versionOf = (fields: readonly OwnField[]) => createHash("sha256").update(JSON.stringify(fields)).digest("hex").slice(0, 16);
const asList = (fields: OwnField[]): OwnFieldList => ({ fields, version: versionOf(fields) });

export async function getOwnFields(): Promise<OwnFieldList> {
  return asList(await readFields(prisma));
}

export async function updateOwnFields(input: UpdateOwnFieldsInput, actor: Actor): Promise<OwnFieldList> {
  return prisma.$transaction(async (tx) => {
    // One save at a time: the version check below then sees every earlier save.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('own-fields'))`;
    const current = await readFields(tx);
    if (versionOf(current) !== input.version) {
      throw new AppError(409, "Someone else changed the fields. Reload to see them, then make your change again", { code: "FIELDS_CHANGED" });
    }
    const merged = mergeOwnFields(current, input.fields);
    if ("problem" in merged) throw AppError.badRequest(merged.problem, { code: "FIELDS_INVALID" });
    const changes = diffConfig({ fields: current }, { fields: merged.fields }, ["fields"]);
    if (changes.length === 0) return asList(current);
    for (const [position, { id, type, place, choices, ...f }] of merged.fields.entries()) {
      const data = { name: f.name, inList: f.inList, newOrder: f.newOrder, onPacking: f.onPacking, onInvoice: f.onInvoice, hidden: f.hidden, position, choices: choices as unknown as Prisma.InputJsonArray };
      await tx.ownField.upsert({ where: { id }, create: { id, type, place, ...data }, update: data });
    }
    await recordConfigRevision(tx, { scope: "own-fields", changes, adminId: actor.adminId, restoredFromId: actor.restoredFromId ?? null });
    return asList(await readFields(tx));
  });
}

/** Puts the list back as it was before one change. Fields added since stay, switched off. */
export async function restoreOwnFieldsRevision(id: string, adminId: string): Promise<OwnFieldList> {
  const rev = await getConfigRevision(id);
  if (!rev || rev.scope !== "own-fields") throw AppError.notFound("That change no longer exists");
  const before = rev.changes.find((c) => c.field === "fields")?.before as unknown as OwnField[];
  return updateOwnFields({ fields: before, version: (await getOwnFields()).version }, { adminId, restoredFromId: id });
}

/** Checked before an order is made on New order, so a missing or wrong field makes no order. Returns what to save with
 * `saveOwnFieldValues` once it exists. */
export async function checkNewOrderFields(typed?: Record<string, string>): Promise<Record<string, string>> {
  const read = readNewOrderFields(await readFields(prisma), typed);
  if ("problem" in read) throw AppError.badRequest(read.problem, { code: "FIELD_INVALID", fieldId: read.fieldId });
  return read.values;
}

type Write = { value: string; setById: string };
/** Where each place keeps what was filled in. */
const PLACES: Record<
  OwnFieldPlace,
  {
    /** As the activity log and a "not found" name it. */
    one: string;
    exists(id: string): Promise<number>;
    held(ids: string[]): Promise<Array<{ recordId: string; fieldId: string; value: string }>>;
    set(id: string, fieldId: string, data: Write): Prisma.PrismaPromise<unknown>;
    empty(id: string, fieldId: string): Prisma.PrismaPromise<unknown>;
  }
> = {
  orders: {
    one: "Order",
    exists: (id) => prisma.order.count({ where: { id } }),
    held: async (ids) => (await prisma.orderOwnField.findMany({ where: { orderId: { in: ids } } })).map((v) => ({ ...v, recordId: v.orderId })),
    set: (orderId, fieldId, data) => prisma.orderOwnField.upsert({ where: { orderId_fieldId: { orderId, fieldId } }, create: { orderId, fieldId, ...data }, update: data }),
    empty: (orderId, fieldId) => prisma.orderOwnField.deleteMany({ where: { orderId, fieldId } }),
  },
  customers: {
    one: "Customer",
    exists: (id) => prisma.customer.count({ where: { id } }),
    held: async (ids) => (await prisma.customerOwnField.findMany({ where: { customerId: { in: ids } } })).map((v) => ({ ...v, recordId: v.customerId })),
    set: (customerId, fieldId, data) => prisma.customerOwnField.upsert({ where: { customerId_fieldId: { customerId, fieldId } }, create: { customerId, fieldId, ...data }, update: data }),
    empty: (customerId, fieldId) => prisma.customerOwnField.deleteMany({ where: { customerId, fieldId } }),
  },
  suppliers: {
    one: "Supplier",
    exists: (id) => prisma.supplier.count({ where: { id } }),
    held: async (ids) => (await prisma.supplierOwnField.findMany({ where: { supplierId: { in: ids } } })).map((v) => ({ ...v, recordId: v.supplierId })),
    set: (supplierId, fieldId, data) => prisma.supplierOwnField.upsert({ where: { supplierId_fieldId: { supplierId, fieldId } }, create: { supplierId, fieldId, ...data }, update: data }),
    empty: (supplierId, fieldId) => prisma.supplierOwnField.deleteMany({ where: { supplierId, fieldId } }),
  },
  employees: {
    one: "Employee",
    exists: (id) => prisma.employee.count({ where: { id } }),
    held: async (ids) => (await prisma.employeeOwnField.findMany({ where: { employeeId: { in: ids } } })).map((v) => ({ ...v, recordId: v.employeeId })),
    set: (employeeId, fieldId, data) => prisma.employeeOwnField.upsert({ where: { employeeId_fieldId: { employeeId, fieldId } }, create: { employeeId, fieldId, ...data }, update: data }),
    empty: (employeeId, fieldId) => prisma.employeeOwnField.deleteMany({ where: { employeeId, fieldId } }),
  },
};
export const ownFieldRecordName = (place: OwnFieldPlace): string => PLACES[place].one;

/** Everything one record holds. */
export async function getOwnFieldValues(place: OwnFieldPlace, recordId: string): Promise<{ ownFields: OwnFieldShown[] }> {
  if (!(await PLACES[place].exists(recordId))) throw AppError.notFound(`${PLACES[place].one} not found`);
  return { ownFields: (await ownFieldsOf(place, [recordId])).get(recordId) ?? [] };
}

/** Saves some of one record's fields; the ones left out are not touched. Returns everything it now holds, and the
 * names of what changed (for the activity log). */
export async function saveOwnFieldValues(place: OwnFieldPlace, recordId: string, input: OwnFieldValuesInput, adminId: string): Promise<{ ownFields: OwnFieldShown[]; changed: string[] }> {
  const fields = new Map((await readFields(prisma)).map((f) => [f.id, f]));
  const at = PLACES[place];
  if (!(await at.exists(recordId))) throw AppError.notFound(`${at.one} not found`);
  const held = new Map((await at.held([recordId])).map((v) => [v.fieldId, v.value]));

  const writes: Array<{ field: OwnField; value: string | null }> = [];
  for (const [id, raw] of Object.entries(input.values)) {
    const field = fields.get(id);
    const now = held.get(id) ?? null;
    if (!field || field.place !== place) throw AppError.badRequest("That field is no longer there. Reload to see the current ones", { code: "FIELD_NOT_OFFERED" });
    const parsed = parseOwnFieldValue(field, raw, now);
    if ("problem" in parsed) throw AppError.badRequest(`${field.name}: ${parsed.problem}`, { code: "FIELD_INVALID", fieldId: id });
    if (parsed.value === now) continue;
    // A field switched off can be emptied, not filled.
    if (field.hidden && parsed.value !== null) throw AppError.badRequest(`"${field.name}" is switched off`, { code: "FIELD_NOT_OFFERED" });
    writes.push({ field, value: parsed.value });
  }
  await prisma.$transaction(writes.map(({ field, value }) => (value === null ? at.empty(recordId, field.id) : at.set(recordId, field.id, { value, setById: adminId }))));
  return { ownFields: (await ownFieldsOf(place, [recordId])).get(recordId) ?? [], changed: writes.map((w) => w.field.name) };
}

const SHOWN = { list: "inList", packing: "onPacking", invoice: "onInvoice" } as const;

/** What each record holds, in the list's order. `only`: just the fields shown on a list's rows, the packing sheet or the
 * invoice. Staff pages only: a customer gets `invoiceFieldsOf` and nothing else. */
export async function ownFieldsOf(place: OwnFieldPlace, ids: string[], { only }: { only?: keyof typeof SHOWN } = {}): Promise<Map<string, OwnFieldShown[]>> {
  const out = new Map<string, OwnFieldShown[]>();
  if (!ids.length) return out;
  const fields = (await readFields(prisma)).filter((f) => f.place === place && (!only || (!f.hidden && f[SHOWN[only]])));
  if (!fields.length) return out;
  const held = new Map((await PLACES[place].held(ids)).map((v) => [`${v.recordId}|${v.fieldId}`, v.value]));
  for (const id of ids) {
    const shown = fields.flatMap((f) => {
      const value = held.get(`${id}|${f.id}`);
      return value === undefined ? [] : [{ id: f.id, name: f.name, value, text: ownFieldText(f, value) }];
    });
    if (shown.length) out.set(id, shown);
  }
  return out;
}

/** What one order's invoice prints of the store's own fields: names and words, no ids. */
export async function invoiceFieldsOf(orderId: string): Promise<InvoiceField[]> {
  const shown = (await ownFieldsOf("orders", [orderId], { only: "invoice" })).get(orderId) ?? [];
  return shown.map(({ name, text }) => ({ name, text }));
}

/** An order list's filter on one field: filled in at all, or holding this value (part of it, for text). */
export function orderOwnFieldWhere(raw: string): Prisma.OrderWhereInput {
  const { id, value } = readOwnFieldFilter(raw);
  return {
    ownFields: {
      some: { fieldId: id, ...(value ? { OR: [{ value }, { field: { type: "text" }, value: { contains: value, mode: "insensitive" } }] } : {}) },
    },
  };
}

/** The same for the customer list, which is raw SQL. `customerId` is the column to match. */
export function customerOwnFieldSql(raw: string, customerId: Prisma.Sql): Prisma.Sql {
  const { id, value } = readOwnFieldFilter(raw);
  const like = `%${value.replace(/[\\%_]/g, "\\$&")}%`;
  const match = value ? Prisma.sql`AND (v."value" = ${value} OR (d."type" = 'text' AND v."value" ILIKE ${like}))` : Prisma.empty;
  return Prisma.sql`EXISTS (SELECT 1 FROM "CustomerOwnField" v JOIN "OwnField" d ON d."id" = v."fieldId" WHERE v."customerId" = ${customerId} AND v."fieldId" = ${id} ${match})`;
}
