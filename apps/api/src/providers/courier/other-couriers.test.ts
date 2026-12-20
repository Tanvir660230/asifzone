import { describe, expect, it } from "vitest";
import { parseOtherCouriers } from "./other-couriers";

describe("parseOtherCouriers (fraudchecker.link answer)", () => {
  it("keeps the couriers that hold parcels, and leaves Steadfast to Steadfast's own answer", () => {
    const records = parseOtherCouriers({
      mobile_number: "01700000000",
      total_parcels: 30,
      apis: {
        Pathao: { courier_name: "Pathao", total_parcels: 12, total_delivered_parcels: 11, total_cancelled_parcels: 1, success: true },
        CarryBee: { courier_name: "Carrybee", total_parcels: 0, total_delivered_parcels: 0, total_cancelled_parcels: 0, status: "notfound" },
        Paperfly: { courier_name: "Paperfly", total_parcels: 3, total_delivered_parcels: 2, total_cancelled_parcels: 1 },
        Steadfast: { courier_name: "Steadfast", total_parcels: 10, total_delivered_parcels: 10, total_cancelled_parcels: 0, status: "ok" },
      },
    });
    expect(records).toEqual([{ name: "Pathao", delivered: 11, returned: 1 }, { name: "Paperfly", delivered: 2, returned: 1 }]);
  });

  it("an empty courier is 'nothing known', never a zero record", () => {
    expect(parseOtherCouriers({ apis: { Pathao: { courier_name: "Pathao", total_parcels: 0, total_delivered_parcels: 0, total_cancelled_parcels: 0, success: true } } })).toEqual([]);
  });

  it("anything that is not the documented shape gives nothing", () => {
    expect(parseOtherCouriers(null)).toEqual([]);
    expect(parseOtherCouriers({ status: "error", message: "Invalid API key" })).toEqual([]);
    expect(parseOtherCouriers({ apis: { Pathao: { total_delivered_parcels: "x", total_cancelled_parcels: -2 } } })).toEqual([]);
  });
});
