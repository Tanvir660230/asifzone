import { describe, expect, it } from "vitest";
import { readBdAddress } from "@clothing-brand/shared";
import { missingFromAddress } from "./address-missing";

const ask = (addressLine: string, district = "", area = "") => missingFromAddress(readBdAddress({ addressLine, district, area }));

describe("what to ask for on the call", () => {
  it("names everything that is missing, and nothing when the rider can find the door", () => {
    expect(ask("Bazar")).toBe("Ask for the district, the thana and the house, road or a landmark");
    expect(ask("Bazar", "Dhaka", "Demra")).toBe("Ask for the house, road or a landmark");
    expect(ask("House 12, Road 5, Demra, Dhaka")).toBeNull();
  });
});
