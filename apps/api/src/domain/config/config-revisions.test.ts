import { describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";
import { diffConfig, toConfigValue } from "./config-revisions";

describe("diffConfig", () => {
  it("keeps only the fields that changed, in the order asked", () => {
    const changes = diffConfig(
      { storeName: "A", tagline: "x", codEnabled: true },
      { storeName: "B", tagline: "x", codEnabled: false },
      ["codEnabled", "tagline", "storeName"],
    );
    expect(changes).toEqual([
      { field: "codEnabled", before: true, after: false },
      { field: "storeName", before: "A", after: "B" },
    ]);
  });

  it("compares money by value, not by representation", () => {
    const changes = diffConfig(
      { courierReturnFeeDhaka: new Prisma.Decimal("60.00"), rewardPointsPerCurrency: new Prisma.Decimal("0.0100") },
      { courierReturnFeeDhaka: 60, rewardPointsPerCurrency: new Prisma.Decimal("0.02") },
      ["courierReturnFeeDhaka", "rewardPointsPerCurrency"],
    );
    expect(changes).toEqual([{ field: "rewardPointsPerCurrency", before: 0.01, after: 0.02 }]);
  });

  it("treats a missing field and null as the same (nothing changed)", () => {
    expect(diffConfig({ tagline: null }, {}, ["tagline"])).toEqual([]);
  });

  it("records clearing a value", () => {
    expect(diffConfig({ tagline: "Hello" }, { tagline: null }, ["tagline"])).toEqual([{ field: "tagline", before: "Hello", after: null }]);
  });
});

describe("toConfigValue", () => {
  it("turns dates and decimals into plain JSON", () => {
    expect(toConfigValue(new Date("2026-12-18T00:00:00Z"))).toBe("2026-12-18T00:00:00.000Z");
    expect(toConfigValue(new Prisma.Decimal("120.50"))).toBe(120.5);
    expect(toConfigValue({ a: new Prisma.Decimal("1"), b: undefined })).toEqual({ a: 1, b: null });
  });
});
