import { describe, expect, it } from "vitest";
import { setStoreConfig } from "@/lib/store-config";
import { addToReply, orderReply, productReply, stockLine } from "./reply-text";

setStoreConfig({ currency: "BDT", timezone: "Asia/Dhaka" } as Parameters<typeof setStoreConfig>[0]);
const v = (size: string, stock: number, more = {}) => ({ size, sizeLabel: null, color: "", stock, ...more });
const product = (more = {}) => ({ name: "Panjabi", slug: "panjabi", basePrice: "1450", compareAtPrice: null, trackInventory: true, variants: [v("M", 5), v("L", 0), v("XL", 2)], ...more }) as unknown as Parameters<typeof productReply>[0];

describe("what the Inbox puts in a reply", () => {
  it("a product: price, only the sizes that can be bought, the link", () => {
    expect(productReply(product(), "https://shop.test")).toBe("Panjabi: ৳1,450\nSize: M, XL\nhttps://shop.test/product/panjabi");
  });

  it("says sold out when nothing can be bought, whatever the count", () => {
    expect(productReply(product({ markedSoldOut: true }), "")).toContain("Sold out now");
    expect(productReply(product({ variants: [v("M", 0)] }), "")).toContain("Sold out now");
    expect(productReply(product({ variants: [v("M", 5, { markedSoldOut: true }), v("L", 1)] }), "")).toContain("Size: L");
  });

  it("says from when sizes cost different amounts, and uses today's price", () => {
    expect(productReply(product({ pricing: { from: 1200, to: 1400, flash: null, listFrom: 1200, compareAt: null, currency: "BDT", variants: {} } }), "")).toContain("Panjabi: from ৳1,200");
  });

  it("shows staff the stock, or that it isn't counted", () => {
    expect(stockLine(product())).toBe("M 5 · L 0 · XL 2");
    expect(stockLine(product({ trackInventory: false }))).toBe("Always in stock: M · L · XL");
    expect(stockLine(product({ variants: [v("", 4)] }))).toBe("4 in stock");
    expect(stockLine(product({ markedSoldOut: true }))).toBe("Shown as sold out");
  });

  it("an order: where it is, and the courier's page when there is one", () => {
    expect(orderReply({ orderNumber: "ORD-1", status: "SHIPPED", courierTrackingLink: "https://courier.test/1" })).toBe("Order ORD-1: Shipped\nhttps://courier.test/1");
    expect(orderReply({ orderNumber: "ORD-1", status: "CONFIRMED", courierTrackingLink: null })).toBe("Order ORD-1: Confirmed");
  });

  it("goes under what is typed", () => {
    expect(addToReply("Hi \n", "x")).toBe("Hi\n\nx");
    expect(addToReply(" ", "x")).toBe("x");
  });
});
