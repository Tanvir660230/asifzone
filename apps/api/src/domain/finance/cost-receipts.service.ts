/**
 * The receipt behind a cost (docs/FINANCE_ADD_COST.md): photos or PDFs kept as private files on the record Add cost made.
 * Only the costs Spending can open have them: an expense, a prepaid cost and a carrying cost.
 */
import { prisma } from "../../config/prisma";
import { addPrivateFile, listPrivateFiles, type PrivateFileOwner } from "../files/private-files.service";
import type { FinanceActor } from "./finance-audit";
import { getFinanceContext } from "./finance-context";
import { financeError } from "./finance-values";

const OWNER_OF = { Expense: "EXPENSE", PrepaidCost: "PREPAID_COST", LandedCost: "LANDED_COST" } as const satisfies Record<string, PrivateFileOwner>;
export type ReceiptSource = keyof typeof OWNER_OF;
export const COST_FILE_OWNERS: readonly string[] = Object.values(OWNER_OF);

async function ownerOf(source: string, id: string): Promise<PrivateFileOwner> {
  const { business } = await getFinanceContext();
  const where = { id, businessId: business.id };
  const select = { id: true } as const;
  const row =
    source === "Expense" ? await prisma.expense.findFirst({ where, select })
    : source === "PrepaidCost" ? await prisma.prepaidCost.findFirst({ where, select })
    : source === "LandedCost" ? await prisma.landedCost.findFirst({ where, select })
    : null;
  if (!row) throw financeError(404, "COST_NOT_FOUND", "That cost wasn't found");
  return OWNER_OF[source as ReceiptSource];
}

export async function listCostReceipts(source: string, id: string) {
  return { files: await listPrivateFiles(await ownerOf(source, id), id) };
}

export async function addCostReceipt(source: string, id: string, file: { originalName: string; buffer: Buffer }, actor: FinanceActor) {
  return { file: await addPrivateFile({ ownerType: await ownerOf(source, id), ownerId: id, kind: "RECEIPT", ...file, adminId: actor.type === "ADMIN" ? actor.adminId : null }) };
}

/** How many receipts each cost has, keyed "source:id" — for a list of costs, in one query. */
export async function countCostReceipts(costs: Array<{ source: ReceiptSource; id: string }>): Promise<Map<string, number>> {
  if (!costs.length) return new Map();
  const rows = await prisma.privateFile.groupBy({ by: ["ownerType", "ownerId"], where: { ownerType: { in: [...COST_FILE_OWNERS] }, ownerId: { in: costs.map((c) => c.id) } }, _count: { _all: true } });
  const sourceOf = Object.fromEntries(Object.entries(OWNER_OF).map(([s, o]) => [o, s]));
  return new Map(rows.map((r) => [`${sourceOf[r.ownerType]}:${r.ownerId}`, r._count._all]));
}
