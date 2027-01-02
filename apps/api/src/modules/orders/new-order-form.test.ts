import { describe, expect, it } from "vitest";
import { NEW_ORDER_DEFAULTS, changedNewOrderForm, missingNewOrderParts, newOrderFormSchema, readNewOrderForm } from "@clothing-brand/shared";

describe("the New order form a store sets up", () => {
  it("is the built-in form until something is changed, and when what is stored can't be read", () => {
    expect(readNewOrderForm(null)).toEqual(NEW_ORDER_DEFAULTS);
    expect(readNewOrderForm({ parts: { email: "sometimes" } })).toEqual(NEW_ORDER_DEFAULTS);
    expect(changedNewOrderForm(NEW_ORDER_DEFAULTS)).toBeNull();
  });
  it("stores only what differs", () => {
    const form = readNewOrderForm({ parts: { heardFrom: "must", coupon: "hide" }, cards: ["items", "customer", "address", "own"] });
    expect(form.parts).toMatchObject({ heardFrom: "must", coupon: "hide", email: "button" });
    expect(changedNewOrderForm(form)).toEqual({ parts: { heardFrom: "must", coupon: "hide" }, cards: ["items", "customer", "address", "own"] });
  });
  it("can't require what a customer can't always answer, drop a card or show one twice", () => {
    expect(newOrderFormSchema.safeParse({ parts: { coupon: "must" } }).success).toBe(false);
    expect(newOrderFormSchema.safeParse({ parts: { price: "button" } }).success).toBe(false);
    expect(newOrderFormSchema.safeParse({ cards: ["items", "customer", "address"] }).success).toBe(false);
    expect(newOrderFormSchema.safeParse({ cards: ["items", "items", "address", "own"] }).success).toBe(false);
  });
  it("names the required parts an order is without", () => {
    const form = readNewOrderForm({ parts: { email: "must", heardFrom: "must" } });
    expect(missingNewOrderParts(form, { customerEmail: null, notes: null })).toEqual(["email", "heardFrom"]);
    expect(missingNewOrderParts(form, { customerEmail: "a@b.co", heardFrom: "TIKTOK" })).toEqual([]);
    expect(missingNewOrderParts(NEW_ORDER_DEFAULTS, {})).toEqual([]);
  });
});
