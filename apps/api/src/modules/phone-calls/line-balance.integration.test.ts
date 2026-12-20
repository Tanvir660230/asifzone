import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../../config/prisma";
import { overrideIntegrationsForTests } from "../../config/integration-overrides";
import { forgetLineBalance, lineBalance, warnLowLineBalance, type BalanceReader } from "./line-balance";

// The IP number's balance on the Calls page, and the once-a-day bell entry while it is low.

const NOW = new Date("2026-12-20T06:00:00Z");
const reader = (amounts: Array<number | Error>) => {
  let calls = 0;
  const read: BalanceReader = async () => {
    const next = amounts[Math.min(calls, amounts.length - 1)]!;
    calls++;
    if (next instanceof Error) throw next;
    return next;
  };
  return { read, count: () => calls };
};

beforeEach(async () => {
  forgetLineBalance();
  await prisma.notification.deleteMany({ where: { type: "order.call_balance_low" } });
});

afterAll(async () => {
  await prisma.notification.deleteMany({ where: { type: "order.call_balance_low" } });
  await prisma.$disconnect();
});

describe("IP number balance", () => {
  it("is not configured without the number and its password, and asks nobody", async () => {
    const undo = overrideIntegrationsForTests({ IPCALL_NUMBER: "", IPCALL_NUMBER_PASSWORD: "" });
    try {
      const r = reader([10]);
      expect(await lineBalance(r.read, NOW)).toMatchObject({ configured: false, balance: null, low: false });
      expect(r.count()).toBe(0);
      expect(await warnLowLineBalance(r.read, NOW)).toBe(false);
    } finally {
      undo();
    }
  });

  it("reads once in ten minutes, keeps the last good reading when a read fails", async () => {
    const undo = overrideIntegrationsForTests({ IPCALL_NUMBER: "09639 333274", IPCALL_NUMBER_PASSWORD: "pw", IPCALL_LOW_BALANCE: "" });
    try {
      const r = reader([141.13, new Error("down")]);
      expect(await lineBalance(r.read, NOW)).toMatchObject({ configured: true, number: "09639333274", balance: 141.13, low: false, lowBelow: 50 });
      await lineBalance(r.read, new Date(NOW.getTime() + 5 * 60_000));
      expect(r.count()).toBe(1);
      const later = await lineBalance(r.read, new Date(NOW.getTime() + 11 * 60_000));
      expect(r.count()).toBe(2);
      expect(later.balance).toBe(141.13);
    } finally {
      undo();
    }
  });

  it("an unreadable balance is unknown, never zero or low", async () => {
    const undo = overrideIntegrationsForTests({ IPCALL_NUMBER: "09639333274", IPCALL_NUMBER_PASSWORD: "pw" });
    try {
      const r = reader([new Error("down")]);
      expect(await lineBalance(r.read, NOW)).toMatchObject({ configured: true, balance: null, low: false });
      expect(await warnLowLineBalance(r.read, NOW)).toBe(false);
      // A failed read is not tried again on every page load, only after two minutes.
      expect(r.count()).toBe(1);
      await lineBalance(r.read, new Date(NOW.getTime() + 3 * 60_000));
      expect(r.count()).toBe(2);
    } finally {
      undo();
    }
  });

  it("warns once a day while the balance is under the line", async () => {
    const undo = overrideIntegrationsForTests({ IPCALL_NUMBER: "09639333274", IPCALL_NUMBER_PASSWORD: "pw", IPCALL_LOW_BALANCE: "100" });
    try {
      const r = reader([42.5]);
      expect(await warnLowLineBalance(r.read, NOW)).toBe(true);
      expect(await warnLowLineBalance(r.read, new Date(NOW.getTime() + 3_600_000))).toBe(false);
      expect(await warnLowLineBalance(r.read, new Date(NOW.getTime() + 25 * 3_600_000))).toBe(true);
      const rows = await prisma.notification.findMany({ where: { type: "order.call_balance_low" } });
      expect(rows).toHaveLength(2);
      expect(rows[0]!.title).toContain("42.5");
    } finally {
      undo();
    }
  });
});
