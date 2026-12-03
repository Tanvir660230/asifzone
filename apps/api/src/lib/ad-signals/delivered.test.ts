import { describe, expect, it } from "vitest";
import { googleClickIds } from "../meta/capi";
import { attributionFromContext } from "./attribution";
import { deliveredValue, googleEmail, isDeliveredTransition } from "./delivered";

describe("isDeliveredTransition", () => {
  it("is the first move into a delivered state only", () => {
    expect(isDeliveredTransition("SHIPPED", "DELIVERED")).toBe(true);
    expect(isDeliveredTransition("PACKED", "PARTIALLY_DELIVERED")).toBe(true);
    expect(isDeliveredTransition("PARTIALLY_DELIVERED", "DELIVERED")).toBe(false);
    expect(isDeliveredTransition("DELIVERED", "RETURNED")).toBe(false);
    expect(isDeliveredTransition("SHIPPED", "CANCELLED")).toBe(false);
  });
});

describe("deliveredValue", () => {
  const items = [
    { variantId: "v1", quantity: 2, returnedQuantity: 1, priceSnapshot: "500" },
    { variantId: "v2", quantity: 1, returnedQuantity: 1, priceSnapshot: "300" },
  ] as never;

  it("is the order total for a full delivery", () => {
    expect(deliveredValue({ status: "DELIVERED", total: "1360", courierCollectedAmount: null, items } as never)).toEqual({
      value: 1360,
      lines: [
        { variantId: "v1", quantity: 2, price: 500 },
        { variantId: "v2", quantity: 1, price: 300 },
      ],
    });
  });

  it("is the cash collected for a partial one, else the kept lines", () => {
    expect(deliveredValue({ status: "PARTIALLY_DELIVERED", total: "1360", courierCollectedAmount: "560", items } as never).value).toBe(560);
    const prepaid = deliveredValue({ status: "PARTIALLY_DELIVERED", total: "1360", courierCollectedAmount: null, items } as never);
    expect(prepaid).toEqual({ value: 500, lines: [{ variantId: "v1", quantity: 1, price: 500 }] });
  });
});

describe("googleEmail", () => {
  it("drops dots and +tags for Gmail only", () => {
    expect(googleEmail(" Rahim.Uddin+eid@Gmail.com ")).toBe("rahimuddin@gmail.com");
    expect(googleEmail("a.b+c@googlemail.com")).toBe("ab@googlemail.com");
    expect(googleEmail("Rahim.Uddin+eid@yahoo.com")).toBe("rahim.uddin+eid@yahoo.com");
  });
});

describe("googleClickIds", () => {
  it("prefers the storefront's cookies, falls back to the Google tag's, and drops junk", () => {
    expect(googleClickIds({ az_gclid: "Cj0KCQiA_abc-123", _gcl_aw: "GCL.1733300000.OTHERclickid" })).toEqual({ gclid: "Cj0KCQiA_abc-123" });
    expect(googleClickIds({ _gcl_aw: "GCL.1733300000.Cj0KCQiA_fromtag", _gcl_gb: "GCL.1733300000.0AAAAAbraid12" })).toEqual({
      gclid: "Cj0KCQiA_fromtag",
      gbraid: "0AAAAAbraid12",
    });
    expect(googleClickIds({ az_gclid: "<script>", _gcl_aw: "nonsense" })).toEqual({});
  });
});

describe("attributionFromContext", () => {
  it("is null for an empty request and records consent only from ad cookies", () => {
    expect(attributionFromContext({})).toBeNull();
    expect(attributionFromContext({ clientIpAddress: "203.0.113.9" })).toMatchObject({ clientIp: "203.0.113.9", adConsent: false });
    expect(attributionFromContext({ gclid: "Cj0KCQiA_abc-123" })).toMatchObject({ gclid: "Cj0KCQiA_abc-123", adConsent: true });
  });
});
