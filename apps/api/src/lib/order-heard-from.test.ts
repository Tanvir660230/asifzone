import { describe, expect, it } from "vitest";
import { adminCreateOrderSchema, heardFromChannel, isOrderHeardFrom, ORDER_HEARD_FROM, ORDER_HEARD_FROM_LABELS } from "@clothing-brand/shared";


describe("where the customer saw the shop", () => {
  it("maps ad channels and leaves word of mouth unmapped", () => {
    expect(heardFromChannel("FACEBOOK")).toBe("facebook");
    expect(heardFromChannel("TIKTOK")).toBe("tiktok");
    expect(heardFromChannel("FRIEND")).toBeNull();
    expect(heardFromChannel("REPEAT")).toBeNull();
    expect(heardFromChannel(null)).toBeNull();
    expect(heardFromChannel("nonsense")).toBeNull();
  });

  it("every value has a label and only listed values pass", () => {
    for (const v of ORDER_HEARD_FROM) expect(ORDER_HEARD_FROM_LABELS[v]).toBeTruthy();
    expect(isOrderHeardFrom("YOUTUBE")).toBe(true);
    expect(isOrderHeardFrom("youtube")).toBe(false);
    expect(isOrderHeardFrom(undefined)).toBe(false);
  });

  it("the manual-order form accepts it as optional and refuses anything else", () => {
    const base = { items: [{ variantId: "cjld2cjxh0000qzrmn831i7rn", quantity: 1 }], customerName: "A", customerPhone: "01712345678", shippingDivision: "Dhaka", shippingDistrict: "Dhaka", shippingArea: "", shippingAddressLine: "Road 1", paymentMethod: "COD" };
    expect(adminCreateOrderSchema.safeParse(base).success).toBe(true);
    expect(adminCreateOrderSchema.safeParse({ ...base, heardFrom: "TIKTOK" }).success).toBe(true);
    expect(adminCreateOrderSchema.safeParse({ ...base, heardFrom: "SNAPCHAT" }).success).toBe(false);
  });
});
