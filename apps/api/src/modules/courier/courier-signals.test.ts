import { describe, expect, it } from "vitest";
import { cancelRequestOf, consignmentUpdateOf, expectationAfter, returnListOf, returnStatusOf, steadfastTime } from "./courier-signals";

// Bodies as Steadfast sent them to Asif Zone (CourierWebhookEvent, December 2026), trimmed.
const RETURN_LIST = {
  status: 3,
  event_id: "3cd1bc1d-d41e-4545-a2eb-126d9152abfc",
  item_count: 2,
  updated_at: "2026-12-18 17:22:32",
  business_id: null,
  consignments: [
    { invoice: "ORD-20261214-N3M4PB", tracking_id: "SFR261215ST05646BABD", consignment_id: 334022004 },
    { invoice: "ORD-20261212-5ITCF4", tracking_id: "SFR261213ST7BBE390BD", consignment_id: 333150014 },
  ],
  notification_type: "return_list_accepted",
};

describe("steadfastTime", () => {
  it("reads Steadfast's Dhaka wall time as an instant", () => {
    expect(steadfastTime("2026-12-18 17:22:32")?.toISOString()).toBe("2026-12-18T11:22:32.000Z");
  });
  it("is null for anything else", () => {
    expect(steadfastTime("yesterday")).toBeNull();
    expect(steadfastTime(undefined)).toBeNull();
  });
});

describe("returnListOf", () => {
  it("reads the parcels Steadfast says it handed back", () => {
    const list = returnListOf(RETURN_LIST);
    expect(list).toEqual({
      eventKey: "3cd1bc1d-d41e-4545-a2eb-126d9152abfc",
      acceptedAt: new Date("2026-12-18T11:22:32.000Z"),
      itemCount: 2,
      parcels: [
        { consignmentId: "334022004", invoice: "ORD-20261214-N3M4PB", trackingCode: "SFR261215ST05646BABD" },
        { consignmentId: "333150014", invoice: "ORD-20261212-5ITCF4", trackingCode: "SFR261213ST7BBE390BD" },
      ],
    });
  });
  it("drops a parcel without a usable consignment id and counts what is left when item_count is missing", () => {
    const list = returnListOf({ ...RETURN_LIST, item_count: undefined, consignments: [{ consignment_id: "abc" }, { consignment_id: 5 }] });
    expect(list?.parcels).toEqual([{ consignmentId: "5", invoice: null, trackingCode: null }]);
    expect(list?.itemCount).toBe(1);
  });
  it("is null for another kind of push", () => {
    expect(returnListOf({ ...RETURN_LIST, notification_type: "return_status" })).toBeNull();
    expect(returnListOf(null)).toBeNull();
  });
});

describe("returnStatusOf", () => {
  it("reads the return progress", () => {
    expect(
      returnStatusOf({ return_status: "Processing", updated_at: "2026-12-18 12:26:43", consignment_id: 334141353, notification_type: "return_status" }),
    ).toEqual({ status: "processing", at: new Date("2026-12-18T06:26:43.000Z") });
  });
  it("is null without a status", () => {
    expect(returnStatusOf({ notification_type: "return_status", consignment_id: 1 })).toBeNull();
  });
});

describe("cancelRequestOf", () => {
  it("keeps the rider's words, the reason and whether it was approved", () => {
    expect(
      cancelRequestOf({
        note: '"কাস্টমার পার্সেল নিবেনা',
        reason_id: 20,
        updated_at: "2026-12-15 10:34:31",
        verify_status: 3,
        consignment_id: 331562467,
        cancel_request_id: 25429833,
        notification_type: "cancel_request",
      }),
    ).toEqual({ id: "25429833", reasonId: 20, note: "কাস্টমার পার্সেল নিবেনা", verify: 3, at: new Date("2026-12-15T04:34:31.000Z") });
  });
  it("is null for another push", () => {
    expect(cancelRequestOf({ notification_type: "tracking_update" })).toBeNull();
  });
});

describe("consignmentUpdateOf", () => {
  it("reads which parcel details were edited and their new values", () => {
    expect(
      consignmentUpdateOf({
        values: { cus_phone: "01711-000000", cod_amount: "1200" },
        changed: ["cus_phone", "cod_amount"],
        notification_type: "consignment_update",
        updated_at: "2026-12-18 16:52:05",
      }),
    ).toEqual({ changed: ["cus_phone", "cod_amount"], values: { cus_phone: "01711-000000", cod_amount: "1200" }, at: new Date("2026-12-18T10:52:05.000Z") });
  });
  it("is null without a list of changes", () => {
    expect(consignmentUpdateOf({ notification_type: "consignment_update" })).toBeNull();
  });
});

describe("expectationAfter", () => {
  const expect0 = { cod: 1200, phone: "01711000000", address: true as const, at: "2026-12-18T00:00:00.000Z" };

  it("ticks off the COD when the panel now says that amount", () => {
    expect(expectationAfter(expect0, { changed: ["cod_amount"], values: { cod_amount: 1200 }, at: null })).toEqual({
      met: ["cod"],
      remaining: { phone: "01711000000", address: true, at: "2026-12-18T00:00:00.000Z" },
    });
  });
  it("does not tick off a different COD", () => {
    expect(expectationAfter(expect0, { changed: ["cod_amount"], values: { cod_amount: 1500 }, at: null }).met).toEqual([]);
  });
  it("matches the phone by its last 11 digits", () => {
    expect(expectationAfter(expect0, { changed: ["cus_phone"], values: { cus_phone: "+880 1711-000000" }, at: null }).met).toEqual(["phone"]);
  });
  it("counts any address edit for an address change, and is empty once all parts are met", () => {
    const r = expectationAfter({ address: true, at: "x" }, { changed: ["cus_address", "note"], values: { cus_address: "anything" }, at: null });
    expect(r).toEqual({ met: ["address"], remaining: null });
  });
  it("keeps a change that a push can't show open even when every checkable part is met", () => {
    const r = expectationAfter({ cod: 900, manual: true, at: "x" }, { changed: ["cod_amount"], values: { cod_amount: 900 }, at: null });
    expect(r).toEqual({ met: ["cod"], remaining: { manual: true, at: "x" } });
  });
  it("ignores an edit made before the change was asked for", () => {
    const r = expectationAfter(expect0, { changed: ["cod_amount"], values: { cod_amount: 1200 }, at: new Date("2026-12-17T00:00:00.000Z") });
    expect(r.met).toEqual([]);
  });
});
