import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PERMISSIONS } from "@clothing-brand/shared";
import { prisma } from "../../config/prisma";
import { ownerId, purgeFinanceTables, RUN } from "../../test-fixtures";
import type { FinanceActor } from "./finance-audit";
import { recordBalanceCheck } from "./balance-checks.service";
import { updateBusinessSettings } from "./chart.service";
import { ensureCommerceAccounting } from "./commerce-setup.service";
import { addCost, addCostOptions } from "./add-cost.service";
import { monthEndChecklist } from "./finance-alerts.service";
import { createFinancialAccount } from "./financial-accounts.service";

// Match the money (docs/FINANCE_ALERTS.md §2): a typed bank or bKash balance is compared with the books, posts nothing,
// and answers the month-end bank step while it agrees.

const MONTH = "2026-11";
const END = "2026-11-30";
let OWNER: FinanceActor;
let bank = "";
let cash = "";
const month = async () => {
  const c = await monthEndChecklist({ month: MONTH });
  return { row: c.money.find((m) => m.account.id === bank), step: c.steps.find((s) => s.key === "bank")!, c };
};
const pay = async (amount: number, date: string, key: string) => {
  const o = await addCostOptions(OWNER);
  await addCost({ kind: "OTHER", amount, date, note: `Cost ${key}`, expenseAccountId: o.defaults.otherAccountId, paidFrom: { kind: "ACCOUNT", financialAccountId: bank } }, OWNER, `bc-${key}-${RUN}`);
};

beforeAll(async () => {
  await purgeFinanceTables();
  const admin = await ownerId();
  OWNER = { type: "ADMIN", adminId: admin, label: "owner@test", permissions: [...PERMISSIONS] };
  await ensureCommerceAccounting(OWNER);
  await updateBusinessSettings({ openingDate: "2026-09-01", reason: "books start" }, OWNER);
  bank = (await createFinancialAccount({ kind: "BANK", name: `City Bank ${RUN}` } as never, OWNER)).id;
  cash = (await createFinancialAccount({ kind: "CASH", name: `Drawer ${RUN}` } as never, OWNER)).id;
});
afterAll(async () => {
  await purgeFinanceTables();
});

describe("match the money", () => {
  it("an account that never moved asks for nothing", async () => {
    const m = await month();
    expect(m.row).toBeUndefined();
    expect(m.step.status).toBe("NOT_APPLICABLE");
  });

  it("asks for a balance, says by how much it differs, and posts nothing", async () => {
    await pay(300, "2026-11-10", "a");
    expect(await month()).toMatchObject({ row: { status: "TODO", check: null }, step: { status: "TODO" } });
    const before = await prisma.journalEntry.count();
    const r = await recordBalanceCheck({ financialAccountId: bank, asOf: END, stated: -320 }, OWNER);
    expect(r).toMatchObject({ matched: false, books: -300, difference: -20 });
    expect(await prisma.journalEntry.count()).toBe(before);
    expect(await month()).toMatchObject({ row: { status: "DIFFERS", check: { stated: -320, books: -300, difference: -20 } }, step: { status: "TODO" } });
  });

  it("entering the missing cost clears it by itself; a later cost in that month brings it back", async () => {
    await pay(20, "2026-11-30", "fee");
    expect(await month()).toMatchObject({ row: { status: "MATCHED" }, step: { status: "DONE" } });
    await pay(5, "2026-11-12", "late");
    expect(await month()).toMatchObject({ row: { status: "DIFFERS", check: { difference: 5 } }, step: { status: "TODO" } });
  });

  it("a balance that agrees on a later day covers the month; one before the month's end does not", async () => {
    await pay(100, "2026-12-05", "dec");
    await recordBalanceCheck({ financialAccountId: bank, asOf: "2026-11-20", stated: -305 }, OWNER);
    expect((await month()).row?.status).toBe("DIFFERS");
    await recordBalanceCheck({ financialAccountId: bank, asOf: "2026-12-06", stated: -425 }, OWNER);
    expect(await month()).toMatchObject({ row: { status: "MATCHED", check: { asOf: "2026-12-06" } }, step: { status: "DONE" } });
  });

  it("refuses a future day, a day before the books, and a cash account", async () => {
    await expect(recordBalanceCheck({ financialAccountId: bank, asOf: "2099-01-01", stated: 1 }, OWNER)).rejects.toMatchObject({ details: { code: "CHECK_IN_FUTURE" } });
    await expect(recordBalanceCheck({ financialAccountId: bank, asOf: "2026-08-31", stated: 1 }, OWNER)).rejects.toMatchObject({ details: { code: "BEFORE_OPENING_DATE" } });
    await expect(recordBalanceCheck({ financialAccountId: cash, asOf: END, stated: 1 }, OWNER)).rejects.toMatchObject({ details: { code: "BALANCE_CHECK_KIND" } });
  });
});
