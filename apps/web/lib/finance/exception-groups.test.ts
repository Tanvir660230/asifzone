import { describe, expect, it } from "vitest";
import type { FinanceException } from "@/lib/api/finance";
import { groupStockExceptions } from "./exception-groups";

const ex = (id: string, kind: string, note: string, change: number, status: FinanceException["status"] = "OPEN"): FinanceException => ({
  id, kind, status, title: id, sourceType: "StockMovement", sourceId: id, orderId: null, orderNumber: null, amount: null,
  details: { note, change, at: `2026-12-0${id.length}T10:00:00.000Z` }, resolution: null, resolutionNote: null, estimatedUnitCost: null, createdAt: "2026-12-01T00:00:00.000Z",
});

describe("stock exceptions grouped by lot or count day", () => {
  it("groups open rows with the same note and kind, biggest first, and skips singles and handled ones", () => {
    const groups = groupStockExceptions([
      ex("a", "UNVALUED_STOCK_RECEIPT", "YG 12-03 lot", 5),
      ex("bb", "UNVALUED_STOCK_RECEIPT", "YG 12-03  lot", 3),
      ex("ccc", "UNVALUED_STOCK_RECEIPT", "YG 12-03 lot", 2),
      ex("d", "UNVALUED_STOCK_RECEIPT", "YG 12-03 lot", 9, "ACKNOWLEDGED"),
      ex("e", "UNVALUED_STOCK_WRITE_OFF", "Stock count 2026-12-05: count fix", -1),
      ex("ff", "UNVALUED_STOCK_WRITE_OFF", "Stock count 2026-12-05: count fix", -2),
      ex("g", "UNVALUED_STOCK_RECEIPT", "One-off", 1),
      ex("h", "MISSING_COST", "YG 12-03 lot", 1),
    ]);
    expect(groups.map((g) => [g.label, g.ids.length, g.units])).toEqual([
      ["YG 12-03 lot", 3, 10],
      ["Stock count 2026-12-05: count fix", 2, -3],
    ]);
  });
});
