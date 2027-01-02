import { describe, expect, it } from "vitest";
import { ORDER_STATUS_NAMES, changedStatusWords, orderStatusWordsSchema, readStatusWords, statusWordProblems } from "@clothing-brand/shared";

// docs/STATUS_NAMES.md: a store calls an order status what it likes; the status itself stays what it is.

describe("own words for the order statuses", () => {
  it("keeps only what was renamed, tidied", () => {
    expect(changedStatusWords({ PENDING: "  To   call ", PACKED: "", SHIPPED: "Shipped" })).toEqual({ PENDING: "To call" });
    expect(changedStatusWords({ PACKED: " " })).toBeNull();
    expect(changedStatusWords({})).toBeNull();
  });
  it("takes a word in Bangla, and refuses one too long or a status that doesn't exist", () => {
    expect(orderStatusWordsSchema.safeParse({ PENDING: "ফোন করা বাকি" }).success).toBe(true);
    expect(orderStatusWordsSchema.safeParse({ PENDING: "x".repeat(21) }).success).toBe(false);
    expect(orderStatusWordsSchema.safeParse({ PENDING: " " }).success).toBe(false);
    expect(orderStatusWordsSchema.safeParse({ ON_THE_ROAD: "On the road" }).success).toBe(false);
  });
  it("refuses two statuses with one name, a built-in name included, but lets two swap names", () => {
    expect(statusWordProblems({ PACKED: "Ready", CONFIRMED: "ready " })).toEqual({ PACKED: "CONFIRMED", CONFIRMED: "PACKED" });
    expect(statusWordProblems({ PACKED: "delivered" })).toEqual({ PACKED: "DELIVERED" });
    expect(statusWordProblems({ PACKED: "Processing", PROCESSING: "Packed" })).toEqual({});
    expect(orderStatusWordsSchema.safeParse({ PACKED: "Delivered" }).success).toBe(false);
  });
  it("reads what is stored, and the built-in names when it can't be read", () => {
    expect(readStatusWords({ PENDING: "To call" })).toEqual({ PENDING: "To call" });
    expect(readStatusWords(null)).toEqual({});
    expect(readStatusWords({ PENDING: 4 })).toEqual({});
    expect(Object.keys(ORDER_STATUS_NAMES)).toHaveLength(10);
  });
});
