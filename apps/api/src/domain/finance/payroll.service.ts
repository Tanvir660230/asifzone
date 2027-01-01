/**
 * Payroll (ERP programme E8, docs/FINANCE_PAYROLL.md) — a configurable structure. The owner defines every pay component;
 * no statutory rule (income tax, provident fund, festival bonus) is built in (blocker B-3: those rules are the owner's).
 *
 *   components   EARNING (basic, allowances, bonus) → an expense account; DEDUCTION (tax, provident fund, advance
 *                recovery) → a liability until remitted; EMPLOYER_CONTRIBUTION → an expense and a liability. Each is a
 *                fixed amount per employee, or a percentage of the employee's basic.
 *   pay run      one per month: drafted from each employee's pay items (joiners / leavers prorated by calendar days),
 *                edited, then posted as ONE journal at the month end — Dr earnings and contributions / Cr salaries
 *                payable (per employee), deductions and contributions payable. Reversed only while nothing is paid.
 *   payment      net pay leaves through a Treasury WITHDRAWAL against salaries payable (one movement for the payslips
 *                chosen; approval thresholds apply); a payslip counts as paid while its movement is live.
 *   remittance   deductions and contributions paid over: a WITHDRAWAL against their liability account.
 *
 * Check payroll.subledger ties salaries payable to the posted payslips less their posted payments.
 */
import { addPrivateFile, listPrivateFiles } from "../files/private-files.service";
import type { PayCalculation, PayComponentKind, PayRunStatus, Prisma, TreasuryMovementStatus } from "@prisma/client";
import { PAYROLL_MAPPING_KEYS } from "@clothing-brand/shared";
import { prisma, type AppTransactionClient } from "../../config/prisma";
import { recordFinanceAudit, type FinanceActor, type FinanceAuditInput } from "./finance-audit";
import { businessToday, getFinanceContext, type FinanceBusinessInfo } from "./finance-context";
import { businessDateOf, dateColumn, financeError, toDecimal, toMajorNumber, toMinor } from "./finance-values";
import { financeTransaction } from "./finance-tx";
import { nextFinanceSequence } from "./suppliers.service";
import { chartState, provisionTemplateAccountsInTx } from "./chart-provisioning";
import { DEFAULT_CHART_OF_ACCOUNTS, defaultNormalBalance } from "@clothing-brand/shared";
import { resolveMappedAccount } from "./chart.service";
import { postJournalInTx, reverseJournalInTx, type JournalLineSpec } from "./journal.service";
import { requestMovementInTx } from "./treasury.service";
import { divRound } from "./costing.service";

const adminOf = (actor: FinanceActor) => (actor.type === "ADMIN" ? actor.adminId : null);
export const employeeNumber = (n: number) => `EMP-${String(n).padStart(3, "0")}`;
export const payRunNumber = (n: number) => `PR-${String(n).padStart(3, "0")}`;
const PAYING_KINDS = new Set(["CASH", "BANK", "MOBILE_WALLET"]);
const LIVE: TreasuryMovementStatus[] = ["PENDING_APPROVAL", "POSTED"];
const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;
const lastDay = (key: string) => new Date(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5, 7)), 0)).toISOString().slice(0, 10);
const daysIn = (key: string) => Number(lastDay(key).slice(8, 10));
const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const rateOf = (v: Prisma.Decimal | number | null | undefined) => (v === null || v === undefined ? null : Number(v));

async function ensureSetup(tx: AppTransactionClient, business: Pick<FinanceBusinessInfo, "id">, actor: FinanceActor) {
  const audits: FinanceAuditInput[] = [];
  const { byCode, mapped } = await chartState(tx, business.id);
  await provisionTemplateAccountsInTx(tx, business, { needed: new Set<string>(PAYROLL_MAPPING_KEYS), byCode, mapped, audits, actor, reason: "Payroll set-up" });
  if (audits.length) await recordFinanceAudit(tx, audits);
  const missing = PAYROLL_MAPPING_KEYS.filter((k) => !mapped.has(k));
  if (missing.length) throw financeError(409, "PAYROLL_MAPPINGS", `Map ${missing.join(", ")} in the chart first`);
}

// ── components ──────────────────────────────────────────────────────────────────────────────────────────────────────

export interface ComponentInput {
  name: string;
  kind: PayComponentKind;
  calculation?: PayCalculation;
  isBasic?: boolean;
  ratePct?: number | null;
  expenseAccountId?: string | null;
  liabilityAccountId?: string | null;
  isActive?: boolean;
  sortOrder?: number;
}

const COMPONENT_INCLUDE = { expenseAccount: { select: { id: true, code: true, name: true } }, liabilityAccount: { select: { id: true, code: true, name: true, type: true } } } satisfies Prisma.PayComponentInclude;
type ComponentRow = Prisma.PayComponentGetPayload<{ include: typeof COMPONENT_INCLUDE }>;
const componentDto = (c: ComponentRow) => ({
  id: c.id, name: c.name, kind: c.kind, calculation: c.calculation, isBasic: c.isBasic, ratePct: rateOf(c.ratePct),
  expenseAccount: c.expenseAccount, liabilityAccount: c.liabilityAccount, isActive: c.isActive, sortOrder: c.sortOrder,
});

async function postableAccount(tx: AppTransactionClient, businessId: string, id: string, types: string[], what: string) {
  const a = await tx.ledgerAccount.findFirst({ where: { id, businessId }, include: { financialAccount: { select: { id: true } }, parent: { select: { code: true } } } });
  if (!a) throw financeError(404, "ACCOUNT_NOT_FOUND", `The ${what} account was not found`);
  if (!a.isPostable || !a.isActive || !types.includes(a.type)) throw financeError(400, "PAYROLL_ACCOUNT", `${a.code} ${a.name} can't be the ${what} account (a postable, active ${types.join(" / ").toLowerCase()} account)`);
  // money moves only through Treasury: a cash / bank / wallet / clearing account is never a payroll account
  if (a.financialAccount) throw financeError(400, "PAYROLL_ACCOUNT", `${a.code} ${a.name} is a money account — pay or recover through Money accounts`);
  // an asset is only ever a receivable the deduction recovers (under 1500 Receivables, e.g. 1520 Employee advances)
  if (a.type === "ASSET" && a.parent?.code !== RECEIVABLES_GROUP) throw financeError(400, "PAYROLL_ACCOUNT", `${a.code} ${a.name} isn't a receivable — a deduction recovers from an account under ${RECEIVABLES_GROUP} Receivables`);
  return a;
}
/** A deduction credits a liability (tax, provident fund withheld) or a receivable it recovers (1520 Employee advances). */
const DEDUCTION_TYPES = ["LIABILITY", "ASSET"];
const RECEIVABLES_GROUP = "1500";

/** Fills the default accounts for a kind and checks the shape (the database checks it again). */
async function componentAccounts(tx: AppTransactionClient, businessId: string, kind: PayComponentKind, input: { expenseAccountId?: string | null; liabilityAccountId?: string | null }) {
  const wantsExpense = kind !== "DEDUCTION";
  const wantsLiability = kind !== "EARNING";
  const expenseId = wantsExpense ? input.expenseAccountId ?? (await resolveMappedAccount(tx, businessId, kind === "EARNING" ? "expense.salaries" : "expense.employer_contributions")).id : null;
  const liabilityId = wantsLiability ? input.liabilityAccountId ?? (await resolveMappedAccount(tx, businessId, "liability.payroll_deductions")).id : null;
  if (expenseId) await postableAccount(tx, businessId, expenseId, ["EXPENSE", "COGS", "OTHER_EXPENSE"], "expense");
  if (liabilityId) await postableAccount(tx, businessId, liabilityId, kind === "DEDUCTION" ? DEDUCTION_TYPES : ["LIABILITY"], kind === "DEDUCTION" ? "deduction" : "liability");
  return { expenseAccountId: expenseId, liabilityAccountId: liabilityId };
}

function checkCalculation(kind: PayComponentKind, calculation: PayCalculation, isBasic: boolean, ratePct: number | null | undefined) {
  if (isBasic && (kind !== "EARNING" || calculation !== "FIXED")) throw financeError(400, "BASIC_COMPONENT", "The basic salary is a fixed earning");
  if (calculation === "PERCENT_OF_BASIC" && (ratePct === null || ratePct === undefined)) throw financeError(400, "COMPONENT_RATE", "A percentage component needs its rate");
}

export async function listComponents() {
  const { business } = await getFinanceContext();
  const rows = await prisma.payComponent.findMany({ where: { businessId: business.id }, include: COMPONENT_INCLUDE, orderBy: [{ isBasic: "desc" }, { sortOrder: "asc" }, { name: "asc" }] });
  return { components: rows.map(componentDto) };
}

export async function createComponent(input: ComponentInput, actor: FinanceActor) {
  const { business } = await getFinanceContext();
  const calculation = input.calculation ?? "FIXED";
  checkCalculation(input.kind, calculation, input.isBasic ?? false, input.ratePct);
  return financeTransaction(async (tx) => {
    await ensureSetup(tx, business, actor);
    if (await tx.payComponent.findFirst({ where: { businessId: business.id, name: { equals: input.name.trim(), mode: "insensitive" } } })) throw financeError(409, "COMPONENT_EXISTS", `A component named ${input.name.trim()} exists`);
    if (input.isBasic && (await tx.payComponent.findFirst({ where: { businessId: business.id, isBasic: true } }))) throw financeError(409, "BASIC_EXISTS", "There is already a basic salary component");
    const accounts = await componentAccounts(tx, business.id, input.kind, input);
    const row = await tx.payComponent.create({
      data: {
        businessId: business.id, name: input.name.trim(), kind: input.kind, calculation, isBasic: input.isBasic ?? false,
        ratePct: calculation === "PERCENT_OF_BASIC" ? input.ratePct!.toFixed(4) : null, ...accounts, isActive: input.isActive ?? true, sortOrder: input.sortOrder ?? 0,
      },
      include: COMPONENT_INCLUDE,
    });
    await recordFinanceAudit(tx, { businessId: business.id, actor, action: "payroll.component_create", entityType: "PayComponent", entityId: row.id, after: componentDto(row) });
    return componentDto(row);
  });
}

/** Name, rate, accounts, order and active flag can change; kind, calculation and basic are fixed once on a payslip. */
export async function updateComponent(id: string, input: Partial<ComponentInput>, actor: FinanceActor) {
  const { business } = await getFinanceContext();
  return financeTransaction(async (tx) => {
    const before = await tx.payComponent.findFirst({ where: { id, businessId: business.id }, include: COMPONENT_INCLUDE });
    if (!before) throw financeError(404, "COMPONENT_NOT_FOUND", "Pay component not found");
    const kind = input.kind ?? before.kind;
    const calculation = input.calculation ?? before.calculation;
    const isBasic = input.isBasic ?? before.isBasic;
    const structural = kind !== before.kind || calculation !== before.calculation || isBasic !== before.isBasic;
    if (structural && (await tx.payslipLine.count({ where: { componentId: id } }))) throw financeError(409, "COMPONENT_IN_USE", "This component is on payslips — its kind and calculation can't change (create a new component)");
    const ratePct = input.ratePct !== undefined ? input.ratePct : rateOf(before.ratePct);
    checkCalculation(kind, calculation, isBasic, ratePct);
    if (input.name && input.name.trim().toLowerCase() !== before.name.toLowerCase() && (await tx.payComponent.findFirst({ where: { businessId: business.id, name: { equals: input.name.trim(), mode: "insensitive" }, id: { not: id } } }))) throw financeError(409, "COMPONENT_EXISTS", `A component named ${input.name.trim()} exists`);
    const accounts = await componentAccounts(tx, business.id, kind, {
      expenseAccountId: input.expenseAccountId !== undefined ? input.expenseAccountId : kind === before.kind ? before.expenseAccountId : null,
      liabilityAccountId: input.liabilityAccountId !== undefined ? input.liabilityAccountId : kind === before.kind ? before.liabilityAccountId : null,
    });
    const row = await tx.payComponent.update({
      where: { id },
      data: { name: input.name?.trim(), kind, calculation, isBasic, ratePct: calculation === "PERCENT_OF_BASIC" ? ratePct!.toFixed(4) : null, ...accounts, isActive: input.isActive, sortOrder: input.sortOrder },
      include: COMPONENT_INCLUDE,
    });
    await recordFinanceAudit(tx, { businessId: business.id, actor, action: "payroll.component_update", entityType: "PayComponent", entityId: id, before: componentDto(before), after: componentDto(row) });
    return componentDto(row);
  });
}

// ── employees ───────────────────────────────────────────────────────────────────────────────────────────────────────

export interface EmployeeInput {
  name: string;
  designation?: string | null;
  department?: string | null;
  phone?: string | null;
  payoutDetails?: string | null;
  joinDate: string;
  leaveDate?: string | null;
  notes?: string | null;
  nidNumber?: string | null;
  address?: string | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  /** The monthly basic salary, in place of `payItems` (the basic component is made when the store has none). */
  basicSalary?: number | null;
}
export interface PayItemInput { componentId: string; amount?: number | null; ratePct?: number | null }

const EMPLOYEE_INCLUDE = { payItems: { include: { component: { include: COMPONENT_INCLUDE } } } } satisfies Prisma.EmployeeInclude;
type EmployeeRow = Prisma.EmployeeGetPayload<{ include: typeof EMPLOYEE_INCLUDE }>;

/** Minor units. The standard month: every pay item at full amount (factor 1), or prorated by days payable. */
export function standardLines(items: Array<{ amount: number | null; ratePct: number | null; component: { id: string; name: string; kind: PayComponentKind; calculation: PayCalculation; isBasic: boolean; ratePct: number | null; isActive: boolean } }>, daysPayable: number, daysInPeriod: number) {
  const prorate = (minor: number) => (daysPayable === daysInPeriod ? minor : Number(divRound(BigInt(minor) * BigInt(daysPayable), BigInt(daysInPeriod))));
  const active = items.filter((i) => i.component.isActive);
  const basic = active.filter((i) => i.component.isBasic).reduce((s, i) => s + prorate(i.amount ?? 0), 0);
  return active
    .map((i) => {
      const c = i.component;
      if (c.calculation === "FIXED") return { componentId: c.id, name: c.name, kind: c.kind, amount: prorate(i.amount ?? 0) };
      const rate = i.ratePct ?? c.ratePct ?? 0;
      return { componentId: c.id, name: c.name, kind: c.kind, amount: Number(divRound(BigInt(basic) * BigInt(Math.round(rate * 10_000)), 100n * 10_000n)) };
    })
    .filter((l) => l.amount > 0);
}

export function totalsOf(lines: Array<{ kind: PayComponentKind; amount: number }>) {
  const sum = (k: PayComponentKind) => lines.filter((l) => l.kind === k).reduce((s, l) => s + l.amount, 0);
  const gross = sum("EARNING");
  const deductions = sum("DEDUCTION");
  return { gross, deductions, net: gross - deductions, employerCost: sum("EMPLOYER_CONTRIBUTION") };
}

const itemsOf = (e: EmployeeRow, cur: string) => e.payItems.map((i) => ({
  amount: i.amount === null ? null : toMinor(i.amount, cur), ratePct: rateOf(i.ratePct),
  component: { id: i.component.id, name: i.component.name, kind: i.component.kind, calculation: i.component.calculation, isBasic: i.component.isBasic, ratePct: rateOf(i.component.ratePct), isActive: i.component.isActive },
}));

function employeeDto(e: EmployeeRow, cur: string, today: string) {
  const m = (n: number) => toMajorNumber(n, cur);
  const standard = totalsOf(standardLines(itemsOf(e, cur), 30, 30));
  const leaveDate = e.leaveDate ? businessDateOf(e.leaveDate) : null;
  return {
    id: e.id, number: employeeNumber(e.number), name: e.name, designation: e.designation, department: e.department, phone: e.phone, payoutDetails: e.payoutDetails,
    joinDate: businessDateOf(e.joinDate), leaveDate, notes: e.notes, status: leaveDate && leaveDate < today ? "LEFT" : "ACTIVE",
    nidNumber: e.nidNumber, address: e.address, emergencyContactName: e.emergencyContactName, emergencyContactPhone: e.emergencyContactPhone, photoFileId: e.photoFileId,
    payItems: e.payItems
      .sort((a, b) => Number(b.component.isBasic) - Number(a.component.isBasic) || a.component.sortOrder - b.component.sortOrder || a.component.name.localeCompare(b.component.name))
      .map((i) => ({ componentId: i.componentId, name: i.component.name, kind: i.component.kind, calculation: i.component.calculation, isBasic: i.component.isBasic, amount: i.amount === null ? null : m(toMinor(i.amount, cur)), ratePct: rateOf(i.ratePct) ?? rateOf(i.component.ratePct) })),
    standard: { gross: m(standard.gross), deductions: m(standard.deductions), net: m(standard.net), employerCost: m(standard.employerCost) },
  };
}

export async function listEmployees() {
  const { business } = await getFinanceContext();
  const cur = business.baseCurrency;
  const today = businessToday(business);
  const rows = await prisma.employee.findMany({ where: { businessId: business.id }, include: EMPLOYEE_INCLUDE, orderBy: { number: "asc" } });
  const employees = rows.map((e) => employeeDto(e, cur, today));
  const active = employees.filter((e) => e.status === "ACTIVE");
  const sum = (k: "gross" | "net" | "employerCost") => toMajorNumber(active.reduce((s, e) => s + toMinor(e.standard[k], cur), 0), cur);
  return { asOf: today, employees, totals: { active: active.length, monthlyGross: sum("gross"), monthlyNet: sum("net"), monthlyEmployerCost: sum("employerCost") } };
}

/** One employee with their papers (the list of them — the files are read one by one through `/files/:id`). */
export async function getEmployee(id: string) {
  const { business } = await getFinanceContext();
  const row = await prisma.employee.findFirst({ where: { id, businessId: business.id }, include: EMPLOYEE_INCLUDE });
  if (!row) throw financeError(404, "EMPLOYEE_NOT_FOUND", "Employee not found");
  return { employee: employeeDto(row, business.baseCurrency, businessToday(business)), files: await listPrivateFiles("EMPLOYEE", id), adjustments: await employeeAdjustments(business.id, id, business.baseCurrency), advances: await employeeAdvances(business.id, id, business.baseCurrency) };
}

/** One each: a new photo or ID card side takes the old one's place. Contracts and other papers add up. */
const SINGLE_KINDS = new Set(["PHOTO", "NID_FRONT", "NID_BACK"]);

export async function addEmployeeFile(id: string, input: { kind: string; label?: string | null; originalName: string; buffer: Buffer }, actor: FinanceActor) {
  const { business } = await getFinanceContext();
  if (!(await prisma.employee.findFirst({ where: { id, businessId: business.id }, select: { id: true } }))) throw financeError(404, "EMPLOYEE_NOT_FOUND", "Employee not found");
  const file = await addPrivateFile({ ownerType: "EMPLOYEE", ownerId: id, kind: input.kind, label: input.label, originalName: input.originalName, buffer: input.buffer, single: SINGLE_KINDS.has(input.kind), adminId: adminOf(actor) });
  // the Employee row changes only with an audit entry beside it (the finance tables enforce it)
  if (input.kind === "PHOTO") await setEmployeePhoto(business.id, id, file.id, actor);
  return { file };
}

/** After a paper is removed: an employee whose photo it was has no photo. */
export async function forgetEmployeeFile(employeeId: string, fileId: string, actor: FinanceActor) {
  const row = await prisma.employee.findFirst({ where: { id: employeeId, photoFileId: fileId }, select: { businessId: true } });
  if (row) await setEmployeePhoto(row.businessId, employeeId, null, actor);
}

async function setEmployeePhoto(businessId: string, employeeId: string, photoFileId: string | null, actor: FinanceActor) {
  await financeTransaction(async (tx) => {
    const before = await tx.employee.findUniqueOrThrow({ where: { id: employeeId }, select: { photoFileId: true } });
    await tx.employee.update({ where: { id: employeeId }, data: { photoFileId } });
    await recordFinanceAudit(tx, { businessId, actor, action: "payroll.employee_photo", entityType: "Employee", entityId: employeeId, before: { photoFileId: before.photoFileId }, after: { photoFileId } });
  });
}

async function payItemsData(tx: AppTransactionClient, businessId: string, items: PayItemInput[], cur: string) {
  const ids = [...new Set(items.map((i) => i.componentId))];
  if (ids.length !== items.length) throw financeError(400, "DUPLICATE_COMPONENT", "A component appears once per employee");
  const comps = await tx.payComponent.findMany({ where: { businessId, id: { in: ids } } });
  if (comps.length !== ids.length) throw financeError(404, "COMPONENT_NOT_FOUND", "Pay component not found");
  return items.map((i) => {
    const c = comps.find((x) => x.id === i.componentId)!;
    if (c.calculation === "FIXED") {
      if (i.amount === null || i.amount === undefined || i.amount < 0) throw financeError(400, "PAY_ITEM_AMOUNT", `${c.name}: an amount is needed`);
      return { componentId: c.id, amount: toDecimal(toMinor(i.amount, cur), cur), ratePct: null };
    }
    if (i.ratePct !== null && i.ratePct !== undefined && (i.ratePct < 0 || i.ratePct > 100)) throw financeError(400, "PAY_ITEM_RATE", `${c.name}: a rate is 0–100%`);
    return { componentId: c.id, amount: null, ratePct: i.ratePct === null || i.ratePct === undefined ? null : i.ratePct.toFixed(4) };
  });
}

/** The store's basic salary component — made on the spot when there is none, so the first employee can be added with
 * a salary and no payroll set-up (human-use track step 2). */
async function basicComponentId(tx: AppTransactionClient, businessId: string, actor: FinanceActor) {
  const basic = await tx.payComponent.findFirst({ where: { businessId, isBasic: true } });
  if (basic) return basic.id;
  const taken = new Set((await tx.payComponent.findMany({ where: { businessId }, select: { name: true } })).map((c) => c.name.toLowerCase()));
  const name = ["Basic salary", "Basic pay", "Monthly salary"].find((n) => !taken.has(n.toLowerCase())) ?? `Basic salary ${taken.size + 1}`;
  const accounts = await componentAccounts(tx, businessId, "EARNING", {});
  const row = await tx.payComponent.create({ data: { businessId, name, kind: "EARNING", calculation: "FIXED", isBasic: true, ratePct: null, ...accounts, isActive: true, sortOrder: 0 }, include: COMPONENT_INCLUDE });
  await recordFinanceAudit(tx, { businessId, actor, action: "payroll.component_create", entityType: "PayComponent", entityId: row.id, after: componentDto(row), reason: "Made with the first salary" });
  return row.id;
}

/** `payItems` with the basic salary set from `basicSalary` (replacing a basic line already there). */
async function withBasic(tx: AppTransactionClient, businessId: string, actor: FinanceActor, items: PayItemInput[], basicSalary: number | null | undefined) {
  if (basicSalary === null || basicSalary === undefined) return items;
  const componentId = await basicComponentId(tx, businessId, actor);
  return [{ componentId, amount: basicSalary }, ...items.filter((i) => i.componentId !== componentId)];
}

export async function createEmployee(input: EmployeeInput & { payItems?: PayItemInput[] }, actor: FinanceActor) {
  const { business } = await getFinanceContext();
  const cur = business.baseCurrency;
  if (input.leaveDate && input.leaveDate < input.joinDate) throw financeError(400, "EMPLOYEE_DATES", "The leaving date is on or after the joining date");
  return financeTransaction(async (tx) => {
    await ensureSetup(tx, business, actor);
    const items = await payItemsData(tx, business.id, await withBasic(tx, business.id, actor, input.payItems ?? [], input.basicSalary), cur);
    const row = await tx.employee.create({
      data: {
        businessId: business.id, number: await nextFinanceSequence(tx, business.id, "employee"), name: input.name.trim(), designation: input.designation ?? null, department: input.department ?? null,
        phone: input.phone ?? null, payoutDetails: input.payoutDetails ?? null, joinDate: dateColumn(input.joinDate), leaveDate: input.leaveDate ? dateColumn(input.leaveDate) : null, notes: input.notes ?? null,
        nidNumber: input.nidNumber ?? null, address: input.address ?? null, emergencyContactName: input.emergencyContactName ?? null, emergencyContactPhone: input.emergencyContactPhone ?? null,
        createdByAdminId: adminOf(actor), payItems: { create: items },
      },
      include: EMPLOYEE_INCLUDE,
    });
    const dto = employeeDto(row, cur, businessToday(business));
    await recordFinanceAudit(tx, { businessId: business.id, actor, action: "payroll.employee_create", entityType: "Employee", entityId: row.id, after: dto });
    return dto;
  });
}

/** Details and, with `payItems`, the whole pay structure (replaces it). A payslip already drafted keeps its figures. */
export async function updateEmployee(id: string, input: Partial<EmployeeInput> & { payItems?: PayItemInput[] }, actor: FinanceActor) {
  const { business } = await getFinanceContext();
  const cur = business.baseCurrency;
  const today = businessToday(business);
  return financeTransaction(async (tx) => {
    const before = await tx.employee.findFirst({ where: { id, businessId: business.id }, include: EMPLOYEE_INCLUDE });
    if (!before) throw financeError(404, "EMPLOYEE_NOT_FOUND", "Employee not found");
    const joinDate = input.joinDate ?? businessDateOf(before.joinDate);
    const leaveDate = input.leaveDate !== undefined ? input.leaveDate : before.leaveDate ? businessDateOf(before.leaveDate) : null;
    if (leaveDate && leaveDate < joinDate) throw financeError(400, "EMPLOYEE_DATES", "The leaving date is on or after the joining date");
    if (input.payItems || (input.basicSalary !== null && input.basicSalary !== undefined)) {
      // a new basic salary alone keeps the other lines of pay as they are
      const current = input.payItems ?? before.payItems.map((i) => ({ componentId: i.componentId, amount: i.amount === null ? null : Number(i.amount), ratePct: i.ratePct === null ? null : Number(i.ratePct) }));
      if (!input.payItems) await ensureSetup(tx, business, actor);
      const items = await payItemsData(tx, business.id, await withBasic(tx, business.id, actor, current, input.basicSalary), cur);
      await tx.employeePayItem.deleteMany({ where: { employeeId: id } });
      if (items.length) await tx.employeePayItem.createMany({ data: items.map((i) => ({ ...i, employeeId: id })) });
    }
    // leave approved for days after they leave is no longer leave: it must not lower their last pay or use up their days
    if (leaveDate) {
      await tx.attendanceDay.deleteMany({ where: { employeeId: id, date: { gt: dateColumn(leaveDate) }, status: { in: ["LEAVE", "UNPAID_LEAVE"] } } });
      await tx.leaveRequest.updateMany({ where: { employeeId: id, fromDate: { gt: dateColumn(leaveDate) }, status: { in: ["PENDING", "APPROVED"] } }, data: { status: "CANCELLED", decidedAt: new Date(), decidedByAdminId: adminOf(actor) } });
      // a leave they are on when they leave ends with their last day
      const running = await tx.leaveRequest.findMany({ where: { employeeId: id, fromDate: { lte: dateColumn(leaveDate) }, toDate: { gt: dateColumn(leaveDate) }, status: { in: ["PENDING", "APPROVED"] } } });
      for (const r of running) {
        const from = businessDateOf(r.fromDate);
        const days = r.status === "APPROVED"
          ? await tx.attendanceDay.count({ where: { employeeId: id, status: r.type, date: { gte: r.fromDate, lte: dateColumn(leaveDate) } } })
          : dayDiff(from, leaveDate) + 1 - (await closedDays(tx, business.id, from, leaveDate)).size;
        await tx.leaveRequest.update({ where: { id: r.id }, data: { toDate: dateColumn(leaveDate), days } });
      }
    }
    const row = await tx.employee.update({
      where: { id },
      data: {
        name: input.name?.trim(), designation: input.designation, department: input.department, phone: input.phone, payoutDetails: input.payoutDetails, notes: input.notes,
        nidNumber: input.nidNumber, address: input.address, emergencyContactName: input.emergencyContactName, emergencyContactPhone: input.emergencyContactPhone,
        joinDate: dateColumn(joinDate), leaveDate: leaveDate ? dateColumn(leaveDate) : null,
      },
      include: EMPLOYEE_INCLUDE,
    });
    await recordFinanceAudit(tx, { businessId: business.id, actor, action: "payroll.employee_update", entityType: "Employee", entityId: id, before: employeeDto(before, cur, today), after: employeeDto(row, cur, today) });
    return employeeDto(row, cur, today);
  });
}

// ── pay runs ────────────────────────────────────────────────────────────────────────────────────────────────────────

const RUN_INCLUDE = {
  payslips: {
    include: {
      employee: { select: { id: true, number: true, name: true, designation: true, payoutDetails: true } },
      lines: { include: { component: { select: { name: true, sortOrder: true, isBasic: true } } } },
      payments: { include: { movement: { select: { id: true, status: true, movementDate: true, fromAccount: { select: { name: true } } } } } },
    },
  },
} satisfies Prisma.PayRunInclude;
type RunRow = Prisma.PayRunGetPayload<{ include: typeof RUN_INCLUDE }>;
type SlipRow = RunRow["payslips"][number];

const KIND_ORDER: Record<PayComponentKind, number> = { EARNING: 0, DEDUCTION: 1, EMPLOYER_CONTRIBUTION: 2 };

function slipPayment(s: SlipRow) {
  const live = s.payments.find((p) => LIVE.includes(p.movement.status));
  return { status: !live ? "UNPAID" : live.movement.status === "POSTED" ? "PAID" : "AWAITING_APPROVAL", movement: live ? { id: live.movement.id, status: live.movement.status, date: businessDateOf(live.movement.movementDate), from: live.movement.fromAccount?.name ?? null } : null } as const;
}

function runDto(r: RunRow, cur: string) {
  const m = (v: Prisma.Decimal) => toMajorNumber(toMinor(v, cur), cur);
  const slips = [...r.payslips].sort((a, b) => a.employee.number - b.employee.number);
  const payslips = slips.map((s) => ({
    id: s.id, employee: { ...s.employee, number: employeeNumber(s.employee.number) }, daysPayable: s.daysPayable, daysInPeriod: s.daysInPeriod,
    gross: m(s.gross), deductions: m(s.deductions), net: m(s.net), employerCost: m(s.employerCost),
    lines: [...s.lines].sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || Number(b.component.isBasic) - Number(a.component.isBasic) || a.component.sortOrder - b.component.sortOrder || a.component.name.localeCompare(b.component.name)).map((l) => ({ componentId: l.componentId, name: l.component.name, kind: l.kind, amount: m(l.amount) })),
    payment: slipPayment(s),
  }));
  const unpaid = payslips.filter((p) => p.payment.status === "UNPAID" && p.net > 0);
  return {
    id: r.id, number: payRunNumber(r.number), periodKey: r.periodKey, payDate: businessDateOf(r.payDate), status: r.status,
    gross: m(r.gross), deductions: m(r.deductions), net: m(r.net), employerCost: m(r.employerCost), notes: r.notes,
    journalEntryId: r.journalEntryId, postedAt: r.postedAt, reversedAt: r.reversedAt, reversalReason: r.reversalReason,
    payslips,
    unpaid: { count: unpaid.length, amount: toMajorNumber(unpaid.reduce((s, p) => s + toMinor(p.net, cur), 0), cur) },
  };
}

async function lockRun(tx: AppTransactionClient, businessId: string, id: string) {
  const [locked] = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM "PayRun" WHERE id = ${id} AND "businessId" = ${businessId} FOR UPDATE`;
  if (!locked) throw financeError(404, "PAY_RUN_NOT_FOUND", "Pay run not found");
  return tx.payRun.findUniqueOrThrow({ where: { id }, include: RUN_INCLUDE });
}

/** Calendar days an employee was employed in the month (0 = not at all). */
function daysEmployed(e: { joinDate: Date; leaveDate: Date | null }, periodKey: string) {
  const from = `${periodKey}-01`;
  const to = lastDay(periodKey);
  const start = businessDateOf(e.joinDate) > from ? businessDateOf(e.joinDate) : from;
  const end = e.leaveDate && businessDateOf(e.leaveDate) < to ? businessDateOf(e.leaveDate) : to;
  return end < start ? 0 : dayDiff(start, end) + 1;
}

async function writeSlip(tx: AppTransactionClient, runId: string, employeeId: string, daysPayable: number, daysInPeriod: number, lines: Array<{ componentId: string; kind: PayComponentKind; amount: number }>, cur: string, existingId?: string) {
  const t = totalsOf(lines);
  if (t.net < 0) throw financeError(400, "NEGATIVE_NET_PAY", "Deductions are more than the earnings on this payslip");
  const data = { daysPayable, daysInPeriod, gross: toDecimal(t.gross, cur), deductions: toDecimal(t.deductions, cur), net: toDecimal(t.net, cur), employerCost: toDecimal(t.employerCost, cur) };
  const slip = existingId ? await tx.payslip.update({ where: { id: existingId }, data }) : await tx.payslip.create({ data: { runId, employeeId, ...data } });
  if (existingId) await tx.payslipLine.deleteMany({ where: { payslipId: slip.id } });
  if (lines.length) await tx.payslipLine.createMany({ data: lines.map((l) => ({ payslipId: slip.id, componentId: l.componentId, kind: l.kind, amount: toDecimal(l.amount, cur) })) });
  return slip;
}

async function refreshRunTotals(tx: AppTransactionClient, runId: string, cur: string) {
  const slips = await tx.payslip.findMany({ where: { runId } });
  const sum = (k: "gross" | "deductions" | "net" | "employerCost") => toDecimal(slips.reduce((s, x) => s + toMinor(x[k], cur), 0), cur);
  await tx.payRun.update({ where: { id: runId }, data: { gross: sum("gross"), deductions: sum("deductions"), net: sum("net"), employerCost: sum("employerCost") } });
}

/** Drafts the month's pay run: a payslip for everyone employed in the month who has a pay structure. */
export async function createPayRun(input: { periodKey: string; payDate?: string | null; notes?: string | null }, actor: FinanceActor) {
  const { business } = await getFinanceContext();
  const cur = business.baseCurrency;
  if (!PERIOD.test(input.periodKey)) throw financeError(400, "PERIOD_KEY", "A month is YYYY-MM");
  if (business.openingDate && lastDay(input.periodKey) < business.openingDate) throw financeError(400, "BEFORE_OPENING_DATE", `The books start on ${business.openingDate}`);
  if (input.periodKey > businessToday(business).slice(0, 7)) throw financeError(409, "MONTH_NOT_STARTED", `${input.periodKey} hasn't started — run payroll in or after the month`);
  const payDate = input.payDate ?? lastDay(input.periodKey);
  if (payDate < `${input.periodKey}-01`) throw financeError(400, "PAY_DATE", "Salaries are paid in or after the month");
  return financeTransaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`finance-pay-run:${business.id}`}))`;
    await ensureSetup(tx, business, actor);
    const live = await tx.payRun.findFirst({ where: { businessId: business.id, periodKey: input.periodKey, status: { not: "REVERSED" } } });
    if (live) throw financeError(409, "PAY_RUN_EXISTS", `${payRunNumber(live.number)} already covers ${input.periodKey}`);
    const employees = await tx.employee.findMany({ where: { businessId: business.id, joinDate: { lte: dateColumn(lastDay(input.periodKey)) } }, include: EMPLOYEE_INCLUDE, orderBy: { number: "asc" } });
    const run = await tx.payRun.create({ data: { businessId: business.id, number: await nextFinanceSequence(tx, business.id, "pay_run"), periodKey: input.periodKey, payDate: dateColumn(payDate), notes: input.notes ?? null, createdByAdminId: adminOf(actor) } });
    const days = daysIn(input.periodKey);
    const extras = await adjustmentLines(tx, business.id, input.periodKey, cur);
    let slips = 0;
    const unpaid = await unpaidDays(tx, business.id, input.periodKey);
    for (const e of employees) {
      const payable = Math.max(0, daysEmployed(e, input.periodKey) - (unpaid.get(e.id) ?? 0));
      if (!payable || !e.payItems.length) continue;
      const lines = withAdjustments(standardLines(itemsOf(e, cur), payable, days), extras.get(e.id));
      if (totalsOf(lines).net < 0) throw financeError(409, "DEDUCTION_OVER_PAY", `${e.name}'s deductions for ${input.periodKey} are more than their pay — lower or cancel one on their page first`);
      await writeSlipWithAdvances(tx, business.id, run, e.id, payable, days, lines, cur, actor, { plan: true });
      slips += 1;
    }
    await refreshRunTotals(tx, run.id, cur);
    await recordFinanceAudit(tx, { businessId: business.id, actor, action: "payroll.run_create", entityType: "PayRun", entityId: run.id, after: { number: payRunNumber(run.number), periodKey: input.periodKey, payslips: slips } });
    return runDto(await tx.payRun.findUniqueOrThrow({ where: { id: run.id }, include: RUN_INCLUDE }), cur);
  });
}

// ── bonus and one-time deduction (human-use track step 3) ─────────────────────────────────────────────────────────────
// Each is its own record for one employee and one month. It rides on the payslip line of its component; the monthly
// salary (the employee's pay items) is never touched. Its state is read from the month's pay run.

type SlipLine = { componentId: string; kind: PayComponentKind; amount: number };
type AdjustmentType = "BONUS" | "DEDUCTION";
const ADJUSTMENT_KIND: Record<AdjustmentType, PayComponentKind> = { BONUS: "EARNING", DEDUCTION: "DEDUCTION" };
const ADJUSTMENT_NAMES: Record<AdjustmentType, string[]> = { BONUS: ["Bonus", "One-time bonus"], DEDUCTION: ["Other deduction", "One-time deduction"] };
export const monthName = (key: string) => new Date(`${key}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

/** The month's live adjustments as payslip lines, per employee (one line per component). */
async function adjustmentLines(tx: AppTransactionClient, businessId: string, periodKey: string, cur: string, employeeId?: string) {
  const rows = await tx.payAdjustment.findMany({ where: { businessId, periodKey, cancelledAt: null, ...(employeeId ? { employeeId } : {}) }, include: { component: { select: { kind: true } } } });
  const out = new Map<string, SlipLine[]>();
  for (const r of rows) out.set(r.employeeId, withAdjustments(out.get(r.employeeId) ?? [], [{ componentId: r.componentId, kind: r.component.kind, amount: toMinor(r.amount, cur) }]));
  return out;
}

/** `lines` with `extra` added in: the same component adds up, a new one gets its own line. */
function withAdjustments<T extends SlipLine>(lines: T[], extra: SlipLine[] | undefined): SlipLine[] {
  const out: SlipLine[] = lines.map((l) => ({ componentId: l.componentId, kind: l.kind, amount: l.amount }));
  for (const x of extra ?? []) {
    const at = out.find((l) => l.componentId === x.componentId);
    if (at) at.amount += x.amount;
    else out.push({ ...x });
  }
  return out.filter((l) => l.amount > 0);
}

/** The pay line bonuses (or one-time deductions) ride on: the one used last, else one by its usual name, else a new one. */
async function adjustmentComponent(tx: AppTransactionClient, businessId: string, type: AdjustmentType, actor: FinanceActor) {
  const kind = ADJUSTMENT_KIND[type];
  const last = await tx.payAdjustment.findFirst({ where: { businessId, type, component: { isActive: true, kind, calculation: "FIXED", isBasic: false } }, orderBy: { createdAt: "desc" }, select: { componentId: true } });
  if (last) return last.componentId;
  const all = await tx.payComponent.findMany({ where: { businessId } });
  const named = all.find((c) => ADJUSTMENT_NAMES[type].some((n) => n.toLowerCase() === c.name.toLowerCase()) && c.kind === kind && c.calculation === "FIXED" && !c.isBasic && c.isActive);
  if (named) return named.id;
  const taken = new Set(all.map((c) => c.name.toLowerCase()));
  const name = ADJUSTMENT_NAMES[type].find((n) => !taken.has(n.toLowerCase())) ?? `${ADJUSTMENT_NAMES[type][0]} ${taken.size + 1}`;
  const accounts = await componentAccounts(tx, businessId, kind, {});
  const row = await tx.payComponent.create({ data: { businessId, name, kind, calculation: "FIXED", isBasic: false, ratePct: null, ...accounts, isActive: true, sortOrder: type === "BONUS" ? 90 : 95 }, include: COMPONENT_INCLUDE });
  await recordFinanceAudit(tx, { businessId, actor, action: "payroll.component_create", entityType: "PayComponent", entityId: row.id, after: componentDto(row), reason: type === "BONUS" ? "Made with the first bonus" : "Made with the first one-time deduction" });
  return row.id;
}

type AdjustmentRow = Prisma.PayAdjustmentGetPayload<{ include: { employee: { select: { name: true; number: true } } } }>;
type LiveRun = { number: number; status: PayRunStatus; payslips: Array<{ employeeId: string }> };
function adjustmentDto(a: AdjustmentRow, run: LiveRun | undefined, cur: string) {
  const onSlip = run?.payslips.some((s) => s.employeeId === a.employeeId) ? run : undefined;
  return {
    id: a.id, employeeId: a.employeeId, employee: `${employeeNumber(a.employee.number)} ${a.employee.name}`, type: a.type, amount: toMajorNumber(toMinor(a.amount, cur), cur), periodKey: a.periodKey, note: a.note,
    state: a.cancelledAt ? ("CANCELLED" as const) : onSlip?.status === "POSTED" ? ("POSTED" as const) : onSlip?.status === "DRAFT" ? ("IN_DRAFT" as const) : ("WAITING" as const),
    run: !a.cancelledAt && onSlip ? payRunNumber(onSlip.number) : null, createdAt: a.createdAt.toISOString(),
  };
}

/** The month's pay run that counts (not a reversed one), per month. */
async function liveRuns(tx: AppTransactionClient | typeof prisma, businessId: string, periodKeys: string[]) {
  const runs = await tx.payRun.findMany({ where: { businessId, periodKey: { in: [...new Set(periodKeys)] }, status: { not: "REVERSED" } }, select: { id: true, number: true, status: true, periodKey: true, payslips: { select: { employeeId: true } } } });
  return new Map(runs.map((r) => [r.periodKey, r]));
}

async function employeeAdjustments(businessId: string, employeeId: string, cur: string) {
  const rows = await prisma.payAdjustment.findMany({ where: { businessId, employeeId }, include: { employee: { select: { name: true, number: true } } }, orderBy: [{ periodKey: "desc" }, { createdAt: "desc" }], take: 200 });
  const runs = await liveRuns(prisma, businessId, rows.map((r) => r.periodKey));
  return rows.map((r) => adjustmentDto(r, runs.get(r.periodKey), cur));
}

/** Give a bonus or take a one-time deduction: for one employee, or for everyone who works that month and has pay set. */
export async function giveAdjustments(input: { type: AdjustmentType; employeeId?: string; everyone?: boolean; amount: number; periodKey: string; note?: string | null }, actor: FinanceActor) {
  const { business } = await getFinanceContext();
  const cur = business.baseCurrency;
  if (!PERIOD.test(input.periodKey)) throw financeError(400, "PERIOD_KEY", "A month is YYYY-MM");
  if (business.openingDate && lastDay(input.periodKey) < business.openingDate) throw financeError(400, "BEFORE_OPENING_DATE", `The books start on ${business.openingDate}`);
  const amount = toMinor(input.amount, cur);
  if (amount <= 0) throw financeError(400, "AMOUNT", "The amount is more than zero");
  return financeTransaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`finance-pay-run:${business.id}`}))`;
    await ensureSetup(tx, business, actor);
    const live = (await liveRuns(tx, business.id, [input.periodKey])).get(input.periodKey);
    if (live?.status === "POSTED") throw financeError(409, "PAY_RUN_POSTED", `Pay for ${monthName(input.periodKey)} is already posted (${payRunNumber(live.number)}) — choose a later month`);
    const found = await tx.employee.findMany({ where: { businessId: business.id, ...(input.everyone ? {} : { id: input.employeeId ?? "" }) }, include: EMPLOYEE_INCLUDE, orderBy: { number: "asc" } });
    if (!input.everyone && !found.length) throw financeError(404, "EMPLOYEE_NOT_FOUND", "Employee not found");
    const people = found.filter((e) => daysEmployed(e, input.periodKey) > 0 && (!input.everyone || e.payItems.length > 0));
    if (!people.length) throw financeError(409, "NOT_EMPLOYED_IN_MONTH", input.everyone ? `Nobody with pay set works in ${monthName(input.periodKey)}` : `${found[0]!.name} doesn't work here in ${monthName(input.periodKey)}`);
    const componentId = await adjustmentComponent(tx, business.id, input.type, actor);
    const kind = ADJUSTMENT_KIND[input.type];
    const run = live ? await lockRun(tx, business.id, live.id) : null;
    const made: AdjustmentRow[] = [];
    for (const e of people) {
      const row = await tx.payAdjustment.create({ data: { businessId: business.id, employeeId: e.id, type: input.type, componentId, amount: toDecimal(amount, cur), periodKey: input.periodKey, note: input.note?.trim() || null, createdByAdminId: adminOf(actor) }, include: { employee: { select: { name: true, number: true } } } });
      made.push(row);
      const slip = run?.payslips.find((s) => s.employeeId === e.id);
      if (run && slip) {
        // the draft payslip takes it at once, on top of whatever the draft already holds
        const lines = withAdjustments(slip.lines.map((l) => ({ componentId: l.componentId, kind: l.kind, amount: toMinor(l.amount, cur) })), [{ componentId, kind, amount }]);
        if (totalsOf(lines).net < 0) throw financeError(400, "DEDUCTION_OVER_PAY", `That is more than ${e.name}'s pay for ${monthName(input.periodKey)}`);
        await writeSlip(tx, run.id, e.id, slip.daysPayable, slip.daysInPeriod, lines, cur, slip.id);
      } else if (input.type === "DEDUCTION") {
        // no payslip yet: it must still fit in a full month's pay with the month's other adjustments
        const lines = withAdjustments(standardLines(itemsOf(e, cur), 30, 30), (await adjustmentLines(tx, business.id, input.periodKey, cur, e.id)).get(e.id));
        if (totalsOf(lines).net < 0) throw financeError(400, "DEDUCTION_OVER_PAY", `That is more than ${e.name}'s pay for ${monthName(input.periodKey)}`);
      }
      await recordFinanceAudit(tx, { businessId: business.id, actor, action: "payroll.adjustment_give", entityType: "PayAdjustment", entityId: row.id, after: { employee: employeeNumber(e.number), type: input.type, amount, periodKey: input.periodKey, note: row.note } });
    }
    const onDraft = run ? made.filter((a) => run.payslips.some((s) => s.employeeId === a.employeeId)).length : 0;
    if (run && onDraft) {
      await refreshRunTotals(tx, run.id, cur);
      await recordFinanceAudit(tx, { businessId: business.id, actor, action: "payroll.payslip_edit", entityType: "PayRun", entityId: run.id, after: { adjustment: input.type, amount, payslips: onDraft }, reason: input.type === "BONUS" ? "Bonus given" : "Deduction added" });
    }
    const after = (await liveRuns(tx, business.id, [input.periodKey])).get(input.periodKey);
    return { adjustments: made.map((a) => adjustmentDto(a, after, cur)) };
  });
}

/** Cancel one: it leaves the draft payslip it sits on. One in a posted month stays — reverse that pay run instead. */
export async function cancelAdjustment(id: string, actor: FinanceActor) {
  const { business } = await getFinanceContext();
  const cur = business.baseCurrency;
  return financeTransaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`finance-pay-run:${business.id}`}))`;
    const row = await tx.payAdjustment.findFirst({ where: { id, businessId: business.id }, include: { employee: { select: { name: true, number: true } } } });
    if (!row) throw financeError(404, "ADJUSTMENT_NOT_FOUND", "That bonus or deduction doesn't exist");
    const live = (await liveRuns(tx, business.id, [row.periodKey])).get(row.periodKey);
    if (row.cancelledAt) return adjustmentDto(row, live, cur);
    const onSlip = live?.payslips.some((s) => s.employeeId === row.employeeId);
    if (live?.status === "POSTED" && onSlip) throw financeError(409, "PAY_RUN_POSTED", `Pay for ${monthName(row.periodKey)} is already posted (${payRunNumber(live.number)}) — it can't be cancelled`);
    const done = await tx.payAdjustment.update({ where: { id }, data: { cancelledAt: new Date(), cancelledByAdminId: adminOf(actor) }, include: { employee: { select: { name: true, number: true } } } });
    if (live && onSlip) {
      const run = await lockRun(tx, business.id, live.id);
      const slip = run.payslips.find((s) => s.employeeId === row.employeeId)!;
      const amount = toMinor(row.amount, cur);
      const lines = slip.lines.map((l) => ({ componentId: l.componentId, kind: l.kind, amount: l.componentId === row.componentId ? Math.max(0, toMinor(l.amount, cur) - amount) : toMinor(l.amount, cur) })).filter((l) => l.amount > 0);
      await writeSlip(tx, run.id, slip.employeeId, slip.daysPayable, slip.daysInPeriod, lines, cur, slip.id);
      await refreshRunTotals(tx, run.id, cur);
      await recordFinanceAudit(tx, { businessId: business.id, actor, action: "payroll.payslip_edit", entityType: "PayRun", entityId: run.id, after: { adjustment: row.type, amount: -amount, employee: employeeNumber(row.employee.number) }, reason: row.type === "BONUS" ? "Bonus cancelled" : "Deduction cancelled" });
    }
    await recordFinanceAudit(tx, { businessId: business.id, actor, action: "payroll.adjustment_cancel", entityType: "PayAdjustment", entityId: id, before: { type: row.type, amount: toMinor(row.amount, cur), periodKey: row.periodKey }, after: { cancelled: true } });
    return adjustmentDto(done, live, cur);
  });
}

// ── attendance and leave (human-use track step 4) ─────────────────────────────────────────────────────────────────────
// One mark per person per day. The store's rule says which marks are not paid; the month's pay run reads it when it is
// started (days paid = days employed − days not paid). A posted month's marks are closed.

type AttendanceMark = "PRESENT" | "ABSENT" | "LEAVE" | "UNPAID_LEAVE";
const DEFAULT_RULE = { absentCutsPay: false, unpaidLeaveCutsPay: true };

async function ruleOf(tx: AppTransactionClient | typeof prisma, businessId: string) {
  const row = await tx.payrollRule.findUnique({ where: { businessId } });
  return row ? { absentCutsPay: row.absentCutsPay, unpaidLeaveCutsPay: row.unpaidLeaveCutsPay } : { ...DEFAULT_RULE };
}
const cutStatuses = (rule: typeof DEFAULT_RULE): AttendanceMark[] => [...(rule.absentCutsPay ? (["ABSENT"] as const) : []), ...(rule.unpaidLeaveCutsPay ? (["UNPAID_LEAVE"] as const) : [])];

/** Days of the month that are not paid, per employee, by the store's rule. */
export async function unpaidDays(tx: AppTransactionClient | typeof prisma, businessId: string, periodKey: string, employeeId?: string) {
  const statuses = cutStatuses(await ruleOf(tx, businessId));
  const out = new Map<string, number>();
  if (!statuses.length) return out;
  const rows = await tx.attendanceDay.groupBy({ by: ["employeeId"], where: { businessId, status: { in: statuses }, date: { gte: dateColumn(`${periodKey}-01`), lte: dateColumn(lastDay(periodKey)) }, ...(employeeId ? { employeeId } : {}) }, _count: { _all: true } });
  for (const r of rows) out.set(r.employeeId, r._count._all);
  return out;
}

export async function payrollRule() {
  const { business } = await getFinanceContext();
  return ruleOf(prisma, business.id);
}

export async function updatePayrollRule(input: { absentCutsPay?: boolean; unpaidLeaveCutsPay?: boolean }, actor: FinanceActor) {
  const { business } = await getFinanceContext();
  return financeTransaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`finance-pay-run:${business.id}`}))`;
    const before = await ruleOf(tx, business.id);
    const after = { ...before, ...(input.absentCutsPay === undefined ? {} : { absentCutsPay: input.absentCutsPay }), ...(input.unpaidLeaveCutsPay === undefined ? {} : { unpaidLeaveCutsPay: input.unpaidLeaveCutsPay }) };
    const drafts = await tx.payRun.findMany({ where: { businessId: business.id, status: "DRAFT" }, select: { periodKey: true } });
    const was = new Map<string, Map<string, number>>();
    for (const d of drafts) was.set(d.periodKey, await unpaidDays(tx, business.id, d.periodKey));
    await tx.payrollRule.upsert({ where: { businessId: business.id }, create: { businessId: business.id, ...after }, update: after });
    for (const d of drafts) await draftFollowsAttendance(tx, business.id, d.periodKey, was.get(d.periodKey)!, await unpaidDays(tx, business.id, d.periodKey), business.baseCurrency, actor);
    await recordFinanceAudit(tx, { businessId: business.id, actor, action: "payroll.rule_update", entityType: "PayrollRule", entityId: business.id, before, after });
    return after;
  });
}

export const workingOn = (date: string) => ({ joinDate: { lte: dateColumn(date) }, OR: [{ leaveDate: null }, { leaveDate: { gte: dateColumn(date) } }] });

/** The days the store is closed from `from` to `to`: its weekly closed days and its holidays, with what to call them. */
export async function closedDays(tx: AppTransactionClient | typeof prisma, businessId: string, from: string, to: string) {
  const [rule, holidays] = await Promise.all([
    tx.payrollRule.findUnique({ where: { businessId }, select: { weeklyOffDays: true } }),
    tx.storeHoliday.findMany({ where: { businessId, date: { gte: dateColumn(from), lte: dateColumn(to) } } }),
  ]);
  const out = new Map<string, string>();
  const weekly = new Set(rule?.weeklyOffDays ?? []);
  if (weekly.size) for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86_400_000) if (weekly.has(new Date(t).getUTCDay())) out.set(new Date(t).toISOString().slice(0, 10), "Weekly day off");
  for (const h of holidays) out.set(businessDateOf(h.date), h.name);
  return out;
}

/** Everyone working on `date`, each with their mark (null = not marked yet). */
export async function attendanceDay(date: string) {
  const { business } = await getFinanceContext();
  const [people, marks, run] = await Promise.all([
    prisma.employee.findMany({ where: { businessId: business.id, ...workingOn(date) }, select: { id: true, number: true, name: true, designation: true, photoFileId: true }, orderBy: { number: "asc" } }),
    prisma.attendanceDay.findMany({ where: { businessId: business.id, date: dateColumn(date) }, select: { employeeId: true, status: true } }),
    prisma.payRun.findFirst({ where: { businessId: business.id, periodKey: date.slice(0, 7), status: "POSTED" }, select: { number: true } }),
  ]);
  const by = new Map(marks.map((m) => [m.employeeId, m.status]));
  const list = people.map((p) => ({ employeeId: p.id, number: employeeNumber(p.number), name: p.name, designation: p.designation, photoFileId: p.photoFileId, status: by.get(p.id) ?? null }));
  const count = (s: AttendanceMark | null) => list.filter((p) => p.status === s).length;
  return {
    date, today: businessToday(business), closed: (await closedDays(prisma, business.id, date, date)).get(date) ?? null, locked: run ? payRunNumber(run.number) : null, rule: await ruleOf(prisma, business.id), people: list,
    totals: { people: list.length, present: count("PRESENT"), absent: count("ABSENT"), leave: count("LEAVE"), unpaidLeave: count("UNPAID_LEAVE"), unmarked: count(null) },
  };
}

/** Mark (or clear) people for one day. Not a day to come, not someone who doesn't work that day, not a posted month. */
export async function markAttendance(input: { date: string; marks: Array<{ employeeId: string; status: AttendanceMark | null }> }, actor: FinanceActor) {
  const { business } = await getFinanceContext();
  if (input.date > businessToday(business)) throw financeError(400, "ATTENDANCE_FUTURE", "That day hasn't come yet");
  const period = input.date.slice(0, 7);
  await financeTransaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`finance-pay-run:${business.id}`}))`;
    const posted = await tx.payRun.findFirst({ where: { businessId: business.id, periodKey: period, status: "POSTED" }, select: { number: true } });
    if (posted) throw financeError(409, "PAY_RUN_POSTED", `Pay for ${monthName(input.date.slice(0, 7))} is already posted (${payRunNumber(posted.number)}) — its attendance is closed`);
    const ids = [...new Set(input.marks.map((m) => m.employeeId))];
    const working = await tx.employee.findMany({ where: { businessId: business.id, id: { in: ids }, ...workingOn(input.date) }, select: { id: true } });
    if (working.length !== ids.length) throw financeError(409, "NOT_EMPLOYED_ON_DAY", "Someone here doesn't work on that day");
    const date = dateColumn(input.date);
    const was = await unpaidDays(tx, business.id, period);
    for (const m of input.marks) {
      if (m.status === null) await tx.attendanceDay.deleteMany({ where: { employeeId: m.employeeId, date } });
      else await tx.attendanceDay.upsert({ where: { employeeId_date: { employeeId: m.employeeId, date } }, create: { businessId: business.id, employeeId: m.employeeId, date, status: m.status, markedByAdminId: adminOf(actor) }, update: { status: m.status, markedByAdminId: adminOf(actor) } });
    }
    await draftFollowsAttendance(tx, business.id, period, was, await unpaidDays(tx, business.id, period), business.baseCurrency, actor);
    await recordFinanceAudit(tx, { businessId: business.id, actor, action: "payroll.attendance_mark", entityType: "AttendanceDay", entityId: input.date, after: { date: input.date, marks: input.marks.length <= 20 ? input.marks : { count: input.marks.length } } });
  });
  return attendanceDay(input.date);
}

/** The month per person: days of each mark, days not marked, and the days the store's rule doesn't pay. */
export async function attendanceSummary(month: string) {
  const { business } = await getFinanceContext();
  const today = businessToday(business);
  const rule = await ruleOf(prisma, business.id);
  const cut = new Set<string>(cutStatuses(rule));
  const [people, rows] = await Promise.all([
    prisma.employee.findMany({ where: { businessId: business.id, joinDate: { lte: dateColumn(lastDay(month)) }, OR: [{ leaveDate: null }, { leaveDate: { gte: dateColumn(`${month}-01`) } }] }, select: { id: true, number: true, name: true, joinDate: true, leaveDate: true }, orderBy: { number: "asc" } }),
    prisma.attendanceDay.groupBy({ by: ["employeeId", "status"], where: { businessId: business.id, date: { gte: dateColumn(`${month}-01`), lte: dateColumn(lastDay(month)) } }, _count: { _all: true } }),
  ]);
  const n = (employeeId: string, s: AttendanceMark) => rows.find((r) => r.employeeId === employeeId && r.status === s)?._count._all ?? 0;
  const until = today < lastDay(month) ? today : lastDay(month);
  // a closed day nobody was marked on is not a day someone forgot to mark
  const closed = [...(await closedDays(prisma, business.id, `${month}-01`, lastDay(month))).keys()];
  const onClosed = closed.length ? await prisma.attendanceDay.findMany({ where: { businessId: business.id, date: { in: closed.map(dateColumn) } }, select: { employeeId: true, date: true } }) : [];
  const markedClosed = new Set(onClosed.map((m) => `${m.employeeId}:${businessDateOf(m.date)}`));
  return {
    month, rule,
    people: people.map((p) => {
      const c = { present: n(p.id, "PRESENT"), absent: n(p.id, "ABSENT"), leave: n(p.id, "LEAVE"), unpaidLeave: n(p.id, "UNPAID_LEAVE") };
      const from = businessDateOf(p.joinDate) > `${month}-01` ? businessDateOf(p.joinDate) : `${month}-01`;
      const to = p.leaveDate && businessDateOf(p.leaveDate) < until ? businessDateOf(p.leaveDate) : until;
      const soFar = to < from ? 0 : dayDiff(from, to) + 1 - closed.filter((d) => d >= from && d <= to && !markedClosed.has(`${p.id}:${d}`)).length;
      return { employeeId: p.id, number: employeeNumber(p.number), name: p.name, ...c, unmarked: Math.max(0, soFar - c.present - c.absent - c.leave - c.unpaidLeave), daysCut: (cut.has("ABSENT") ? c.absent : 0) + (cut.has("UNPAID_LEAVE") ? c.unpaidLeave : 0) };
    }),
  };
}

// ── advance and loan (human-use track step 3) ─────────────────────────────────────────────────────────────────────────
// Money given now (a movement: Dr 1520 Employee advances / Cr the money account) and taken back from pay. Each payslip's
// "advance repayment" line is the truth for that month; AdvanceRecovery rows say which advance it pays down. What is
// still owed = given − what POSTED pay runs took back. A draft's share is only planned.

const ADVANCE_ACCOUNT_CODE = "1520";
const ADVANCE_COMPONENT_NAMES = ["Advance repayment", "Loan repayment", "Advance taken back"];

/** 1520 Employee advances — made from the chart template when the business doesn't have it yet. */
async function advanceAccount(tx: AppTransactionClient, businessId: string, actor: FinanceActor) {
  let account = await tx.ledgerAccount.findFirst({ where: { businessId, code: ADVANCE_ACCOUNT_CODE } });
  if (!account) {
    const t = DEFAULT_CHART_OF_ACCOUNTS.find((a) => a.code === ADVANCE_ACCOUNT_CODE)!;
    const parent = t.parent ? await tx.ledgerAccount.findFirst({ where: { businessId, code: t.parent, type: t.type, isPostable: false } }) : null;
    account = await tx.ledgerAccount.create({ data: { businessId, code: t.code, name: t.name, type: t.type, normalBalance: t.normalBalance ?? defaultNormalBalance(t.type), parentId: parent?.id ?? null, isPostable: true, isSystem: true, isSensitive: t.sensitive ?? false } });
    await recordFinanceAudit(tx, { businessId, actor, action: "account.create", entityType: "LedgerAccount", entityId: account.id, after: account, reason: "Made with the first employee advance" });
  }
  if (account.type !== "ASSET" || !account.isPostable || !account.isActive) throw financeError(409, "ADVANCE_ACCOUNT", `Account ${ADVANCE_ACCOUNT_CODE} must be an active asset account to hold employee advances`);
  return account;
}

/** The pay lines that take advances back: deductions that credit the advances account. */
async function advanceComponentIds(tx: AppTransactionClient | typeof prisma, businessId: string) {
  const account = await tx.ledgerAccount.findFirst({ where: { businessId, code: ADVANCE_ACCOUNT_CODE }, select: { id: true } });
  if (!account) return new Set<string>();
  return new Set((await tx.payComponent.findMany({ where: { businessId, kind: "DEDUCTION", liabilityAccountId: account.id }, select: { id: true } })).map((c) => c.id));
}

async function advanceComponent(tx: AppTransactionClient, businessId: string, actor: FinanceActor) {
  const account = await advanceAccount(tx, businessId, actor);
  const have = await tx.payComponent.findFirst({ where: { businessId, kind: "DEDUCTION", calculation: "FIXED", isActive: true, liabilityAccountId: account.id }, orderBy: { createdAt: "asc" } });
  if (have) return have.id;
  const taken = new Set((await tx.payComponent.findMany({ where: { businessId }, select: { name: true } })).map((c) => c.name.toLowerCase()));
  const name = ADVANCE_COMPONENT_NAMES.find((n) => !taken.has(n.toLowerCase())) ?? `${ADVANCE_COMPONENT_NAMES[0]} ${taken.size + 1}`;
  const row = await tx.payComponent.create({ data: { businessId, name, kind: "DEDUCTION", calculation: "FIXED", isBasic: false, ratePct: null, expenseAccountId: null, liabilityAccountId: account.id, isActive: true, sortOrder: 99 }, include: COMPONENT_INCLUDE });
  await recordFinanceAudit(tx, { businessId, actor, action: "payroll.component_create", entityType: "PayComponent", entityId: row.id, after: componentDto(row), reason: "Made with the first employee advance" });
  return row.id;
}

/** An employee's advances that are given (their movement is posted), oldest first, with what is not yet spoken for:
 * the amount less what posted AND draft payslips take (other than `exceptPayslipId`, the one being written). */
async function openAdvances(tx: AppTransactionClient, businessId: string, employeeId: string, cur: string, exceptPayslipId?: string) {
  const rows = await tx.employeeAdvance.findMany({
    where: { businessId, employeeId, movement: { status: "POSTED" } },
    include: { recoveries: { where: { payslip: { run: { status: { in: ["DRAFT", "POSTED"] } } }, ...(exceptPayslipId ? { payslipId: { not: exceptPayslipId } } : {}) }, select: { amount: true } } },
    orderBy: [{ givenOn: "asc" }, { createdAt: "asc" }],
  });
  return rows.map((a) => ({ id: a.id, firstPeriodKey: a.firstPeriodKey, instalment: toMinor(a.instalment, cur), left: toMinor(a.amount, cur) - a.recoveries.reduce((s, r) => s + toMinor(r.amount, cur), 0) })).filter((a) => a.left > 0);
}

/**
 * Writes a payslip and keeps its advance repayment in step. `plan`: the lines are the month's standard ones, so the
 * instalments due this month are added (never more than the pay left after the other lines). Otherwise the lines are
 * taken as given. Either way the repayment line is then shared out over the advances — the ones due first, then the
 * oldest — and more than is owed is refused.
 */
async function writeSlipWithAdvances(tx: AppTransactionClient, businessId: string, run: { id: string; periodKey: string }, employeeId: string, daysPayable: number, daysInPeriod: number, given: SlipLine[], cur: string, actor: FinanceActor, opts: { plan: boolean; existingId?: string }) {
  const open = await openAdvances(tx, businessId, employeeId, cur, opts.existingId);
  const due = open.filter((a) => a.firstPeriodKey <= run.periodKey);
  let lines = given;
  if (opts.plan && due.length) {
    const take = Math.min(due.reduce((s, a) => s + Math.min(a.instalment, a.left), 0), Math.max(0, totalsOf(lines).net));
    if (take > 0) lines = withAdjustments(lines, [{ componentId: await advanceComponent(tx, businessId, actor), kind: "DEDUCTION", amount: take }]);
  }
  const slip = await writeSlip(tx, run.id, employeeId, daysPayable, daysInPeriod, lines, cur, opts.existingId);
  const ids = await advanceComponentIds(tx, businessId);
  let amount = lines.filter((l) => ids.has(l.componentId)).reduce((s, l) => s + l.amount, 0);
  await tx.advanceRecovery.deleteMany({ where: { payslipId: slip.id } });
  if (!amount) return slip;
  const share = new Map<string, number>();
  const give = (a: { id: string; left: number }, n: number) => { if (n > 0) { share.set(a.id, (share.get(a.id) ?? 0) + n); a.left -= n; amount -= n; } };
  for (const a of due) give(a, Math.min(a.instalment, a.left, amount));
  for (const a of [...due, ...open.filter((x) => !due.includes(x))]) give(a, Math.min(a.left, amount));
  // An advance kept by hand (a plain withdrawal against 1520 and a standing deduction, with no record here) is left
  // alone: only someone with advances on record is held to what they still owe.
  if (amount > 0 && share.size) throw financeError(400, "ADVANCE_OVER", `That takes back more than the advance still owed (${toMajorNumber([...share.values()].reduce((t, n) => t + n, 0), cur)})`);
  await tx.advanceRecovery.createMany({ data: [...share].map(([advanceId, n]) => ({ advanceId, payslipId: slip.id, amount: toDecimal(n, cur) })) });
  return slip;
}

/**
 * A draft payslip follows something recorded elsewhere. `days`: the days paid move, and only the lines that depend on
 * days move with them — whatever was set by hand on the draft stays. `extra` is added on top. Pay that got smaller
 * takes back less of an advance this month; it never goes below zero.
 */
async function shiftDraftSlip(tx: AppTransactionClient, businessId: string, run: RunRow, employeeId: string, change: { days?: number; extra?: SlipLine[] }, cur: string, actor: FinanceActor) {
  const slip = run.payslips.find((s) => s.employeeId === employeeId);
  if (!slip) return false;
  const days = Math.min(slip.daysInPeriod, Math.max(0, change.days ?? slip.daysPayable));
  let lines: SlipLine[] = slip.lines.map((l) => ({ componentId: l.componentId, kind: l.kind, amount: toMinor(l.amount, cur) }));
  if (days !== slip.daysPayable) {
    const e = await tx.employee.findUniqueOrThrow({ where: { id: employeeId }, include: EMPLOYEE_INCLUDE });
    const was = standardLines(itemsOf(e, cur), slip.daysPayable, slip.daysInPeriod);
    const now = standardLines(itemsOf(e, cur), days, slip.daysInPeriod);
    for (const id of new Set([...was, ...now].map((l) => l.componentId))) {
      const to = now.find((l) => l.componentId === id);
      const delta = (to?.amount ?? 0) - (was.find((l) => l.componentId === id)?.amount ?? 0);
      const at = lines.find((l) => l.componentId === id);
      if (at) at.amount = Math.max(0, at.amount + delta);
      else if (to && delta > 0) lines.push({ componentId: id, kind: to.kind, amount: delta });
    }
  }
  lines = withAdjustments(lines, change.extra);
  let over = -totalsOf(lines).net;
  if (over > 0) {
    const ids = await advanceComponentIds(tx, businessId);
    for (const l of lines) if (ids.has(l.componentId) && over > 0) { const cut = Math.min(l.amount, over); l.amount -= cut; over -= cut; }
    if (over > 0) throw financeError(409, "DEDUCTION_OVER_PAY", `${slip.employee.name}'s deductions for ${monthName(run.periodKey)} would be more than their pay — lower or cancel one on their page first`);
    lines = lines.filter((l) => l.amount > 0);
  }
  await writeSlipWithAdvances(tx, businessId, run, employeeId, days, slip.daysInPeriod, lines, cur, actor, { plan: false, existingId: slip.id });
  return true;
}

/** The month's draft pay run takes a change in days not paid (a mark, or the store's rule) at once. */
export async function draftFollowsAttendance(tx: AppTransactionClient, businessId: string, periodKey: string, was: Map<string, number>, now: Map<string, number>, cur: string, actor: FinanceActor) {
  const moved = [...new Set([...was.keys(), ...now.keys()])].filter((id) => (was.get(id) ?? 0) !== (now.get(id) ?? 0));
  if (!moved.length) return;
  const draft = await tx.payRun.findFirst({ where: { businessId, periodKey, status: "DRAFT" }, select: { id: true } });
  if (!draft) return;
  const run = await lockRun(tx, businessId, draft.id);
  let changed = 0;
  for (const id of moved) {
    const slip = run.payslips.find((s) => s.employeeId === id);
    if (slip && (await shiftDraftSlip(tx, businessId, run, id, { days: slip.daysPayable - ((now.get(id) ?? 0) - (was.get(id) ?? 0)) }, cur, actor))) changed += 1;
  }
  if (!changed) return;
  await refreshRunTotals(tx, run.id, cur);
  await recordFinanceAudit(tx, { businessId, actor, action: "payroll.payslip_edit", entityType: "PayRun", entityId: run.id, after: { attendance: true, payslips: changed }, reason: "Attendance changed" });
}

const ADVANCE_INCLUDE = { movement: { select: { status: true, fromAccount: { select: { name: true } } } }, recoveries: { select: { amount: true, payslip: { select: { run: { select: { status: true } } } } } } } satisfies Prisma.EmployeeAdvanceInclude;
type AdvanceRow = Prisma.EmployeeAdvanceGetPayload<{ include: typeof ADVANCE_INCLUDE }>;
function advanceDto(a: AdvanceRow, cur: string) {
  const m = (n: number) => toMajorNumber(n, cur);
  const sum = (status: PayRunStatus) => a.recoveries.filter((r) => r.payslip.run.status === status).reduce((s, r) => s + toMinor(r.amount, cur), 0);
  const amount = toMinor(a.amount, cur);
  const repaid = sum("POSTED");
  return {
    id: a.id, employeeId: a.employeeId, amount: m(amount), givenOn: businessDateOf(a.givenOn), instalment: m(toMinor(a.instalment, cur)), firstPeriodKey: a.firstPeriodKey, note: a.note, from: a.movement.fromAccount?.name ?? null,
    repaid: m(repaid), inDraft: m(sum("DRAFT")), balance: m(amount - repaid),
    status: a.movement.status === "PENDING_APPROVAL" ? ("AWAITING_APPROVAL" as const) : a.movement.status !== "POSTED" ? ("VOID" as const) : amount - repaid <= 0 ? ("REPAID" as const) : ("OWED" as const),
    createdAt: a.createdAt.toISOString(),
  };
}

async function employeeAdvances(businessId: string, employeeId: string, cur: string) {
  const rows = await prisma.employeeAdvance.findMany({ where: { businessId, employeeId }, include: ADVANCE_INCLUDE, orderBy: [{ givenOn: "desc" }, { createdAt: "desc" }], take: 100 });
  return rows.map((r) => advanceDto(r, cur));
}

/** Give an advance or a loan: the money leaves `fromFinancialAccountId` on `givenOn`; pay takes it back from `firstPeriodKey`. */
export async function giveAdvance(input: { employeeId: string; amount: number; fromFinancialAccountId: string; givenOn?: string; instalment?: number | null; firstPeriodKey: string; note?: string | null }, actor: FinanceActor, idempotencyKey: string | null) {
  if (!idempotencyKey) throw financeError(400, "IDEMPOTENCY_KEY_REQUIRED", "Send an Idempotency-Key header with every payment");
  const { business } = await getFinanceContext();
  const cur = business.baseCurrency;
  if (!PERIOD.test(input.firstPeriodKey)) throw financeError(400, "PERIOD_KEY", "A month is YYYY-MM");
  const givenOn = input.givenOn ?? businessToday(business);
  const amount = toMinor(input.amount, cur);
  const instalment = input.instalment === null || input.instalment === undefined ? amount : toMinor(input.instalment, cur);
  if (amount <= 0 || instalment <= 0) throw financeError(400, "AMOUNT", "The amount is more than zero");
  if (instalment > amount) throw financeError(400, "INSTALMENT", "The instalment can't be more than the advance");
  return financeTransaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`finance-pay-run:${business.id}`}))`;
    const e = await tx.employee.findFirst({ where: { id: input.employeeId, businessId: business.id } });
    if (!e) throw financeError(404, "EMPLOYEE_NOT_FOUND", "Employee not found");
    if (e.leaveDate && businessDateOf(e.leaveDate) < givenOn) throw financeError(409, "EMPLOYEE_LEFT", `${e.name} no longer works here`);
    await ensureSetup(tx, business, actor);
    const fa = await payingAccount(tx, business.id, input.fromFinancialAccountId);
    const account = await advanceAccount(tx, business.id, actor);
    const { movement, replayed } = await requestMovementInTx(tx, business, {
      kind: "WITHDRAWAL", movementDate: givenOn, amount: toMajorNumber(amount, cur), fromFinancialAccountId: fa.id, counterAccountId: account.id,
      description: `Advance to ${e.name} (${employeeNumber(e.number)})`.slice(0, 300),
    }, actor, `payroll-advance:${idempotencyKey}`);
    if (replayed) {
      const prior = await tx.employeeAdvance.findUnique({ where: { movementId: movement.id }, include: ADVANCE_INCLUDE });
      if (!prior) throw financeError(409, "IDEMPOTENCY_KEY_REUSED", "This key was used for another money movement");
      return { ...advanceDto(prior, cur), replayed: true };
    }
    const row = await tx.employeeAdvance.create({ data: { businessId: business.id, employeeId: e.id, amount: toDecimal(amount, cur), givenOn: dateColumn(givenOn), instalment: toDecimal(instalment, cur), firstPeriodKey: input.firstPeriodKey, note: input.note?.trim() || null, movementId: movement.id, createdByAdminId: adminOf(actor) } });
    if (movement.status === "POSTED") {
      // a month already drafted, from the advance's first month on, takes its instalment now
      const drafts = await tx.payRun.findMany({ where: { businessId: business.id, status: "DRAFT", periodKey: { gte: input.firstPeriodKey } }, select: { id: true }, orderBy: { periodKey: "asc" } });
      let left = amount;
      for (const d of drafts) {
        const run = await lockRun(tx, business.id, d.id);
        const slip = run.payslips.find((s) => s.employeeId === e.id);
        const take = slip ? Math.min(instalment, left, Math.max(0, toMinor(slip.net, cur))) : 0;
        if (take <= 0) continue;
        await shiftDraftSlip(tx, business.id, run, e.id, { extra: [{ componentId: await advanceComponent(tx, business.id, actor), kind: "DEDUCTION", amount: take }] }, cur, actor);
        left -= take;
        await refreshRunTotals(tx, run.id, cur);
        await recordFinanceAudit(tx, { businessId: business.id, actor, action: "payroll.payslip_edit", entityType: "PayRun", entityId: run.id, after: { advance: take, employee: employeeNumber(e.number) }, reason: "Advance given" });
      }
    }
    await recordFinanceAudit(tx, { businessId: business.id, actor, action: "payroll.advance_give", entityType: "EmployeeAdvance", entityId: row.id, after: { employee: employeeNumber(e.number), amount, instalment, firstPeriodKey: input.firstPeriodKey, movement: movement.status } });
    return { ...advanceDto(await tx.employeeAdvance.findUniqueOrThrow({ where: { id: row.id }, include: ADVANCE_INCLUDE }), cur), replayed: false };
  });
}

/** Draft only: change the days paid (recomputes the standard lines) or set the lines themselves (one-off bonus, overtime). */
export async function updatePayslip(runId: string, payslipId: string, input: { daysPayable?: number; lines?: Array<{ componentId: string; amount: number }> }, actor: FinanceActor) {
  const { business } = await getFinanceContext();
  const cur = business.baseCurrency;
  return financeTransaction(async (tx) => {
    const run = await lockRun(tx, business.id, runId);
    if (run.status !== "DRAFT") throw financeError(409, "PAY_RUN_NOT_DRAFT", "Only a draft pay run can be edited");
    const slip = run.payslips.find((s) => s.id === payslipId);
    if (!slip) throw financeError(404, "PAYSLIP_NOT_FOUND", "Payslip not found");
    const daysPayable = input.daysPayable ?? slip.daysPayable;
    if (daysPayable < 0 || daysPayable > slip.daysInPeriod) throw financeError(400, "DAYS_PAYABLE", `Days paid are 0–${slip.daysInPeriod}`);
    let lines: Array<{ componentId: string; kind: PayComponentKind; amount: number }>;
    if (input.lines) {
      const ids = [...new Set(input.lines.map((l) => l.componentId))];
      if (ids.length !== input.lines.length) throw financeError(400, "DUPLICATE_COMPONENT", "A component appears once per payslip");
      const comps = await tx.payComponent.findMany({ where: { businessId: business.id, id: { in: ids } } });
      if (comps.length !== ids.length) throw financeError(404, "COMPONENT_NOT_FOUND", "Pay component not found");
      lines = input.lines.filter((l) => l.amount > 0).map((l) => ({ componentId: l.componentId, kind: comps.find((c) => c.id === l.componentId)!.kind, amount: toMinor(l.amount, cur) }));
    } else {
      const e = await tx.employee.findUniqueOrThrow({ where: { id: slip.employeeId }, include: EMPLOYEE_INCLUDE });
      lines = withAdjustments(standardLines(itemsOf(e, cur), daysPayable, slip.daysInPeriod), (await adjustmentLines(tx, business.id, run.periodKey, cur, slip.employeeId)).get(slip.employeeId));
    }
    const before = { daysPayable: slip.daysPayable, net: toMinor(slip.net, cur), lines: slip.lines.map((l) => [l.component.name, toMinor(l.amount, cur)]) };
    await writeSlipWithAdvances(tx, business.id, run, slip.employeeId, daysPayable, slip.daysInPeriod, lines, cur, actor, { plan: !input.lines, existingId: slip.id });
    await refreshRunTotals(tx, run.id, cur);
    await recordFinanceAudit(tx, { businessId: business.id, actor, action: "payroll.payslip_edit", entityType: "PayRun", entityId: run.id, before, after: { employee: employeeNumber(slip.employee.number), daysPayable, lines: lines.map((l) => [l.componentId, l.amount]) } });
    return runDto(await tx.payRun.findUniqueOrThrow({ where: { id: run.id }, include: RUN_INCLUDE }), cur);
  });
}

/** Draft only: add a payslip (an employee's standard month) or remove one. */
export async function setPayslipPresence(runId: string, employeeId: string, present: boolean, actor: FinanceActor) {
  const { business } = await getFinanceContext();
  const cur = business.baseCurrency;
  return financeTransaction(async (tx) => {
    const run = await lockRun(tx, business.id, runId);
    if (run.status !== "DRAFT") throw financeError(409, "PAY_RUN_NOT_DRAFT", "Only a draft pay run can be edited");
    const slip = run.payslips.find((s) => s.employeeId === employeeId);
    if (present && !slip) {
      const e = await tx.employee.findFirst({ where: { id: employeeId, businessId: business.id }, include: EMPLOYEE_INCLUDE });
      if (!e) throw financeError(404, "EMPLOYEE_NOT_FOUND", "Employee not found");
      if (!e.payItems.length) throw financeError(409, "NO_PAY_STRUCTURE", `${e.name} has no pay set up — add their pay first`);
      const days = daysIn(run.periodKey);
      const employed = daysEmployed(e, run.periodKey);
      if (!employed) throw financeError(409, "NOT_EMPLOYED_IN_MONTH", `${e.name} wasn't employed in ${run.periodKey}`);
      const payable = Math.max(0, employed - ((await unpaidDays(tx, business.id, run.periodKey, e.id)).get(e.id) ?? 0));
      await writeSlipWithAdvances(tx, business.id, run, e.id, payable, days, withAdjustments(standardLines(itemsOf(e, cur), payable, days), (await adjustmentLines(tx, business.id, run.periodKey, cur, e.id)).get(e.id)), cur, actor, { plan: true });
    } else if (!present && slip) {
      await tx.payslip.delete({ where: { id: slip.id } });
    } else return runDto(run, cur);
    await refreshRunTotals(tx, run.id, cur);
    await recordFinanceAudit(tx, { businessId: business.id, actor, action: present ? "payroll.payslip_add" : "payroll.payslip_remove", entityType: "PayRun", entityId: run.id, after: { employeeId } });
    return runDto(await tx.payRun.findUniqueOrThrow({ where: { id: run.id }, include: RUN_INCLUDE }), cur);
  });
}

export async function deleteDraftPayRun(id: string, actor: FinanceActor) {
  const { business } = await getFinanceContext();
  await financeTransaction(async (tx) => {
    const run = await lockRun(tx, business.id, id);
    if (run.status !== "DRAFT") throw financeError(409, "PAY_RUN_NOT_DRAFT", "Only a draft pay run can be deleted — reverse a posted one");
    await tx.payRun.delete({ where: { id } });
    await recordFinanceAudit(tx, { businessId: business.id, actor, action: "payroll.run_delete", entityType: "PayRun", entityId: id, before: { number: payRunNumber(run.number), periodKey: run.periodKey } });
  });
}

/** Posts the run: ONE journal at the month end. Earnings and contributions by expense account; net pay per employee. */
export async function postPayRun(id: string, actor: FinanceActor) {
  const { business } = await getFinanceContext();
  const cur = business.baseCurrency;
  return financeTransaction(async (tx) => {
    const run = await lockRun(tx, business.id, id);
    if (run.status !== "DRAFT") throw financeError(409, "PAY_RUN_NOT_DRAFT", `${payRunNumber(run.number)} is ${run.status.toLowerCase()}`);
    if (!run.payslips.length) throw financeError(400, "PAY_RUN_EMPTY", "The pay run has no payslips");
    await ensureSetup(tx, business, actor);
    const comps = await tx.payComponent.findMany({ where: { businessId: business.id, id: { in: [...new Set(run.payslips.flatMap((s) => s.lines.map((l) => l.componentId)))] } } });
    const comp = new Map(comps.map((c) => [c.id, c]));
    const debit = new Map<string, number>();
    const credit = new Map<string, number>();
    const add = (m: Map<string, number>, k: string, v: number) => m.set(k, (m.get(k) ?? 0) + v);
    for (const s of run.payslips) {
      for (const l of s.lines) {
        const c = comp.get(l.componentId)!;
        const v = toMinor(l.amount, cur);
        if (l.kind === "EARNING") add(debit, c.expenseAccountId!, v);
        else if (l.kind === "DEDUCTION") add(credit, c.liabilityAccountId!, v);
        else { add(debit, c.expenseAccountId!, v); add(credit, c.liabilityAccountId!, v); }
      }
    }
    for (const accountId of [...debit.keys()]) await postableAccount(tx, business.id, accountId, ["EXPENSE", "COGS", "OTHER_EXPENSE"], "expense");
    for (const accountId of [...credit.keys()]) await postableAccount(tx, business.id, accountId, DEDUCTION_TYPES, "deduction / liability");
    const payable = await resolveMappedAccount(tx, business.id, "liability.salaries_payable");
    const label = `Payroll ${run.periodKey} (${payRunNumber(run.number)})`;
    const lines: JournalLineSpec[] = [
      ...[...debit].filter(([, v]) => v > 0).map(([accountId, v]) => ({ accountId, debit: v, credit: 0, memo: label })),
      ...[...credit].filter(([, v]) => v > 0).map(([accountId, v]) => ({ accountId, debit: 0, credit: v, memo: label })),
      ...run.payslips.filter((s) => toMinor(s.net, cur) > 0).map((s) => ({ accountId: payable.id, debit: 0, credit: toMinor(s.net, cur), memo: `Net pay — ${employeeNumber(s.employee.number)} ${s.employee.name}`, partyType: "Employee", partyId: s.employeeId })),
    ];
    if (!lines.length) throw financeError(400, "PAY_RUN_EMPTY", "The pay run has nothing to post");
    const { entry } = await postJournalInTx(tx, business, { entryDate: lastDay(run.periodKey), description: label, kind: "ADJUSTMENT", sourceType: "PayRun", sourceId: run.id, idempotencyKey: `pay-run:${run.id}`, lines }, actor);
    await tx.payRun.update({ where: { id }, data: { status: "POSTED", journalEntryId: entry.id, postedAt: new Date(), postedByAdminId: adminOf(actor) } });
    await recordFinanceAudit(tx, { businessId: business.id, actor, action: "payroll.run_post", entityType: "PayRun", entityId: id, before: { status: "DRAFT" }, after: { status: "POSTED", journal: entry.number, netMinor: toMinor(run.net, cur) } });
    return runDto(await tx.payRun.findUniqueOrThrow({ where: { id }, include: RUN_INCLUDE }), cur);
  });
}

/** Reverses a posted run — refused while any of its payslips has a live payment (reverse or reject that first). */
export async function reversePayRun(id: string, reason: string, actor: FinanceActor) {
  const { business } = await getFinanceContext();
  const cur = business.baseCurrency;
  return financeTransaction(async (tx) => {
    const run = await lockRun(tx, business.id, id);
    if (run.status !== "POSTED") throw financeError(409, "PAY_RUN_NOT_POSTED", "Only a posted pay run can be reversed");
    if (run.payslips.some((s) => slipPayment(s).status !== "UNPAID")) throw financeError(409, "PAYSLIPS_PAID", "Some payslips are paid — reverse those payments first");
    // dated like the run (its month end), so the month nets to zero — a run may be posted before its month ends
    await reverseJournalInTx(tx, business, run.journalEntryId!, reason, lastDay(run.periodKey), actor);
    await tx.payRun.update({ where: { id }, data: { status: "REVERSED", reversedAt: new Date(), reversalReason: reason } });
    await recordFinanceAudit(tx, { businessId: business.id, actor, action: "payroll.run_reverse", entityType: "PayRun", entityId: id, before: { status: "POSTED" }, after: { status: "REVERSED" }, reason });
    return runDto(await tx.payRun.findUniqueOrThrow({ where: { id }, include: RUN_INCLUDE }), cur);
  });
}

async function payingAccount(tx: AppTransactionClient, businessId: string, id: string) {
  const fa = await tx.financialAccount.findFirst({ where: { id, businessId } });
  if (!fa) throw financeError(404, "FINANCIAL_ACCOUNT_NOT_FOUND", "Money account not found");
  if (!PAYING_KINDS.has(fa.kind)) throw financeError(400, "PAYMENT_SOURCE_KIND", `${fa.name} is a clearing account — use cash, a bank or a wallet`);
  return fa;
}

/** Pays the net pay of the chosen (default: every unpaid) payslips of a posted run — one money movement. Idempotent. */
export async function payPayslips(runId: string, input: { payslipIds?: string[]; fromFinancialAccountId: string; paymentDate?: string; reference?: string | null }, actor: FinanceActor, idempotencyKey: string | null) {
  if (!idempotencyKey) throw financeError(400, "IDEMPOTENCY_KEY_REQUIRED", "Send an Idempotency-Key header with every payment");
  const { business } = await getFinanceContext();
  const cur = business.baseCurrency;
  const paymentDate = input.paymentDate ?? businessToday(business);
  return financeTransaction(async (tx) => {
    const run = await lockRun(tx, business.id, runId);
    const prior = await tx.treasuryMovement.findFirst({ where: { businessId: business.id, idempotencyKey: `payroll-pay:${idempotencyKey}` }, select: { id: true } });
    if (prior) {
      const paidHere = await tx.payslipPayment.count({ where: { movementId: prior.id, payslip: { runId } } });
      if (!paidHere) throw financeError(409, "IDEMPOTENCY_KEY_REUSED", "This key was used for another money movement");
      return { run: runDto(run, cur), movementId: prior.id, replayed: true };
    }
    if (run.status !== "POSTED") throw financeError(409, "PAY_RUN_NOT_POSTED", "Post the pay run before paying it");
    if (paymentDate < `${run.periodKey}-01`) throw financeError(400, "PAYMENT_DATE", "Salaries are paid in or after the month");
    const chosen = input.payslipIds?.length ? run.payslips.filter((s) => input.payslipIds!.includes(s.id)) : run.payslips;
    if (input.payslipIds?.length && chosen.length !== new Set(input.payslipIds).size) throw financeError(404, "PAYSLIP_NOT_FOUND", "Payslip not found in this run");
    const due = chosen.filter((s) => slipPayment(s).status === "UNPAID" && toMinor(s.net, cur) > 0);
    if (input.payslipIds?.length && due.length !== chosen.length) throw financeError(409, "PAYSLIP_ALREADY_PAID", "Some of these payslips are paid or awaiting approval");
    if (!due.length) throw financeError(409, "NOTHING_TO_PAY", "Every payslip of this run is paid");
    const fa = await payingAccount(tx, business.id, input.fromFinancialAccountId);
    const total = due.reduce((s, x) => s + toMinor(x.net, cur), 0);
    const payable = await resolveMappedAccount(tx, business.id, "liability.salaries_payable");
    const { movement } = await requestMovementInTx(tx, business, {
      kind: "WITHDRAWAL", movementDate: paymentDate, amount: toMajorNumber(total, cur), fromFinancialAccountId: fa.id, counterAccountId: payable.id,
      reference: input.reference ?? null, description: `Salaries ${run.periodKey} — ${due.length === 1 ? due[0]!.employee.name : `${due.length} employees`} (${payRunNumber(run.number)})`.slice(0, 300),
    }, actor, `payroll-pay:${idempotencyKey}`);
    const audits: FinanceAuditInput[] = [];
    for (const s of due) {
      const p = await tx.payslipPayment.create({ data: { payslipId: s.id, movementId: movement.id, amount: s.net } });
      audits.push({ businessId: business.id, actor, action: "payroll.pay", entityType: "PayslipPayment", entityId: p.id, after: { run: payRunNumber(run.number), employee: employeeNumber(s.employee.number), netMinor: toMinor(s.net, cur), movement: movement.status } });
    }
    await recordFinanceAudit(tx, audits);
    return { run: runDto(await tx.payRun.findUniqueOrThrow({ where: { id: runId }, include: RUN_INCLUDE }), cur), movementId: movement.id, replayed: false };
  });
}

/** Posted credit balance (minor units) of a liability account. */
async function liabilityBalance(tx: AppTransactionClient | typeof prisma, businessId: string, accountId: string, cur: string) {
  const [b] = await tx.$queryRaw<Array<{ d: Prisma.Decimal; c: Prisma.Decimal }>>`
    SELECT COALESCE(SUM(l.debit), 0) AS d, COALESCE(SUM(l.credit), 0) AS c FROM "JournalLine" l JOIN "JournalEntry" e ON e.id = l."entryId"
    WHERE e."businessId" = ${businessId} AND e.status = 'POSTED' AND l."accountId" = ${accountId}`;
  return toMinor(b!.c, cur) - toMinor(b!.d, cur);
}

/** The liability accounts payroll withholds into: every deduction / contribution component's, and the default one. */
async function payrollLiabilityAccounts(tx: AppTransactionClient | typeof prisma, businessId: string) {
  const comps = await tx.payComponent.findMany({ where: { businessId, liabilityAccountId: { not: null } }, select: { liabilityAccountId: true } });
  const ids = new Set(comps.map((c) => c.liabilityAccountId!));
  const map = await tx.accountMapping.findFirst({ where: { businessId, key: "liability.payroll_deductions" } });
  if (map) ids.add(map.accountId);
  // only liabilities are paid over; a recovery account (an asset such as 1520) is settled by the deduction itself
  return tx.ledgerAccount.findMany({ where: { id: { in: [...ids] }, type: "LIABILITY" }, select: { id: true, code: true, name: true }, orderBy: { code: "asc" } });
}

/** Pays withheld deductions / contributions over (tax authority, provident fund). Never more than is owed. Idempotent. */
export async function remitDeductions(input: { liabilityAccountId: string; amount: number; fromFinancialAccountId: string; paymentDate?: string; periodKey?: string | null; reference?: string | null }, actor: FinanceActor, idempotencyKey: string | null) {
  if (!idempotencyKey) throw financeError(400, "IDEMPOTENCY_KEY_REQUIRED", "Send an Idempotency-Key header with every remittance");
  const { business } = await getFinanceContext();
  const cur = business.baseCurrency;
  if (input.periodKey && !PERIOD.test(input.periodKey)) throw financeError(400, "PERIOD_KEY", "A month is YYYY-MM");
  return financeTransaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`finance-payroll-remit:${business.id}`}))`;
    const prior = await tx.treasuryMovement.findFirst({ where: { businessId: business.id, idempotencyKey: `payroll-remit:${idempotencyKey}` }, include: { payrollRemittance: true } });
    if (prior) {
      if (!prior.payrollRemittance) throw financeError(409, "IDEMPOTENCY_KEY_REUSED", "This key was used for another money movement");
      return { remittanceId: prior.payrollRemittance.id, movementId: prior.id, replayed: true };
    }
    const allowed = await payrollLiabilityAccounts(tx, business.id);
    const account = allowed.find((a) => a.id === input.liabilityAccountId);
    if (!account) throw financeError(400, "NOT_A_PAYROLL_LIABILITY", "Choose a payroll deduction or contribution account");
    const amount = toMinor(input.amount, cur);
    if (amount <= 0) throw financeError(400, "REMITTANCE_AMOUNT", "A remittance is more than zero");
    const pending = await tx.payrollRemittance.findMany({ where: { businessId: business.id, liabilityAccountId: account.id, movement: { status: "PENDING_APPROVAL" } }, select: { amount: true } });
    const owed = (await liabilityBalance(tx, business.id, account.id, cur)) - pending.reduce((s, p) => s + toMinor(p.amount, cur), 0);
    if (amount > owed) throw financeError(409, "REMITTANCE_TOO_LARGE", `Only ${toMajorNumber(Math.max(0, owed), cur)} is owed on ${account.code} ${account.name}`);
    const fa = await payingAccount(tx, business.id, input.fromFinancialAccountId);
    const { movement } = await requestMovementInTx(tx, business, {
      kind: "WITHDRAWAL", movementDate: input.paymentDate ?? businessToday(business), amount: toMajorNumber(amount, cur), fromFinancialAccountId: fa.id, counterAccountId: account.id,
      reference: input.reference ?? null, description: `Payroll remittance — ${account.name}${input.periodKey ? ` ${input.periodKey}` : ""}`.slice(0, 300),
    }, actor, `payroll-remit:${idempotencyKey}`);
    const r = await tx.payrollRemittance.create({ data: { businessId: business.id, liabilityAccountId: account.id, movementId: movement.id, amount: toDecimal(amount, cur), periodKey: input.periodKey ?? null, reference: input.reference ?? null, createdByAdminId: adminOf(actor) } });
    await recordFinanceAudit(tx, { businessId: business.id, actor, action: "payroll.remit", entityType: "PayrollRemittance", entityId: r.id, after: { account: account.code, amountMinor: amount, movement: movement.status } });
    return { remittanceId: r.id, movementId: movement.id, replayed: false };
  });
}

export async function getPayRun(id: string) {
  const { business } = await getFinanceContext();
  const run = await prisma.payRun.findFirst({ where: { id, businessId: business.id }, include: RUN_INCLUDE });
  if (!run) throw financeError(404, "PAY_RUN_NOT_FOUND", "Pay run not found");
  return runDto(run, business.baseCurrency);
}

/** The payroll page: runs, what is owed to employees and to the authorities, and the next month to run. */
export async function payrollOverview() {
  const { business } = await getFinanceContext();
  const cur = business.baseCurrency;
  const today = businessToday(business);
  const runs = await prisma.payRun.findMany({ where: { businessId: business.id }, include: RUN_INCLUDE, orderBy: [{ periodKey: "desc" }, { number: "desc" }], take: 36 });
  const dtos = runs.map((r) => runDto(r, cur));
  const liabilities = await payrollLiabilityAccounts(prisma, business.id);
  const remittances = await prisma.payrollRemittance.findMany({ where: { businessId: business.id }, include: { movement: { select: { status: true, movementDate: true, fromAccount: { select: { name: true } } } }, liabilityAccount: { select: { code: true, name: true } } }, orderBy: { createdAt: "desc" }, take: 50 });
  const withheld = [];
  for (const a of liabilities) withheld.push({ account: a, owed: toMajorNumber(await liabilityBalance(prisma, business.id, a.id, cur), cur) });
  const live = new Set(dtos.filter((r) => r.status !== "REVERSED").map((r) => r.periodKey));
  const thisMonth = today.slice(0, 7);
  const employees = await prisma.employee.findMany({ where: { businessId: business.id }, select: { joinDate: true, leaveDate: true, payItems: { select: { id: true } } } });
  // the first month from the start of payroll in which someone with a pay structure was employed and no live run exists
  const paidMonths = employees.filter((e) => e.payItems.length).map((e) => businessDateOf(e.joinDate).slice(0, 7)).sort();
  let next: string | null = null;
  if (paidMonths.length) {
    const start = await payrollStartMonth(business.id, business.openingDate, today);
    const startKey = paidMonths[0]! > start ? paidMonths[0]! : start;
    for (let k = startKey; k <= thisMonth; k = addMonth(k)) {
      if (!live.has(k) && employees.some((e) => e.payItems.length && daysEmployed(e, k) > 0)) { next = k; break; }
    }
  }
  const unpaid = dtos.filter((r) => r.status === "POSTED").reduce((s, r) => s + toMinor(r.unpaid.amount, cur), 0);
  return {
    asOf: today, runs: dtos, nextRunMonth: next,
    unpaidNet: toMajorNumber(unpaid, cur),
    withheld,
    remittances: remittances.map((r) => ({ id: r.id, account: r.liabilityAccount, amount: toMajorNumber(toMinor(r.amount, cur), cur), periodKey: r.periodKey, reference: r.reference, status: r.movement.status, date: businessDateOf(r.movement.movementDate), from: r.movement.fromAccount?.name ?? null })),
  };
}

/** When payroll began here: the first pay run's month; before any run, last month (or the books' opening month, if later)
 * — months before the owner adopted payroll were paid outside it and are not asked for. */
export async function payrollStartMonth(businessId: string, openingDate: string | null, today: string) {
  const first = await prisma.payRun.findFirst({ where: { businessId }, orderBy: { periodKey: "asc" }, select: { periodKey: true } });
  if (first) return first.periodKey;
  const i = Number(today.slice(0, 4)) * 12 + Number(today.slice(5, 7)) - 2;
  const lastMonth = `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
  const opening = openingDate?.slice(0, 7) ?? "";
  return lastMonth > opening ? lastMonth : opening;
}

const addMonth = (key: string) => {
  const i = Number(key.slice(0, 4)) * 12 + Number(key.slice(5, 7));
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
};

/** For the cash forecast: net pay posted and not paid (by run pay date), and the standard monthly net of active staff. */
export async function payrollCashOutlook(businessId: string, cur: string, today: string) {
  const runs = await prisma.payRun.findMany({ where: { businessId, status: { in: ["DRAFT", "POSTED"] } }, include: RUN_INCLUDE });
  const unpaid = runs.map((r) => ({ periodKey: r.periodKey, payDate: businessDateOf(r.payDate), number: payRunNumber(r.number), status: r.status, amount: r.payslips.filter((s) => slipPayment(s).status === "UNPAID").reduce((s, x) => s + toMinor(x.net, cur), 0) })).filter((r) => r.amount > 0);
  const employees = await prisma.employee.findMany({ where: { businessId, OR: [{ leaveDate: null }, { leaveDate: { gte: dateColumn(today) } }] }, include: EMPLOYEE_INCLUDE });
  const monthlyNet = employees.reduce((s, e) => s + totalsOf(standardLines(itemsOf(e, cur), 30, 30)).net, 0);
  return { unpaid, monthlyNet, coveredMonths: new Set(runs.map((r) => r.periodKey)) };
}
