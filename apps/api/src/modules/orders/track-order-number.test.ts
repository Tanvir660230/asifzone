import { describe, expect, it } from "vitest";
import { trackOrderSchema } from "@clothing-brand/shared";

const read = (orderNumber: string) => trackOrderSchema.safeParse({ orderNumber, phone: "01712345678" });

describe("tracking: the order number as customers type it", () => {
  it.each(["ORD-20261225-XXL9I5", "ord-20261225-xxl9i5", " #ORD-20261225-XXL9I5 ", "ORD - 20261225 - XXL9I5", "ORD–20261225–XXL9I5"])("%s finds the order", (typed) => {
    expect(read(typed).data?.orderNumber).toBe("ORD-20261225-XXL9I5");
  });
  it("only spaces is still refused", () => expect(read("  ").success).toBe(false));
});
