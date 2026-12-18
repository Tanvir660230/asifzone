import { describe, expect, it } from "vitest";
import { NO_AUTO, placeFromAddress } from "./address-autofill";
import { tidyPhoneInput } from "../phone-input";

const empty = { district: "", area: "" };

describe("placeFromAddress", () => {
  it("fills district and thana from an English or Bangla address", () => {
    expect(placeFromAddress("Rail gate, demra, dhaka", empty, NO_AUTO).place).toEqual({ district: "Dhaka", area: "Demra" });
    expect(placeFromAddress("বাসা ১২, ডেমরা, ঢাকা", empty, NO_AUTO).place).toEqual({ district: "Dhaka", area: "Demra" });
    const r = placeFromAddress("বাসা ১২, সাভার", empty, NO_AUTO);
    expect(r.place).toEqual({ district: "Dhaka", area: "Savar" });
    expect(r.auto).toEqual({ district: true, area: true });
  });

  it("fills only the district when no thana is written", () => {
    const r = placeFromAddress("Chowrasta, gazipur", empty, NO_AUTO);
    expect(r.place).toEqual({ district: "Gazipur", area: "" });
    expect(r.auto).toEqual({ district: true, area: false });
  });

  it("asks which one when a thana name is shared and no district says", () => {
    const r = placeFromAddress("Bazar road, Kaliganj", empty, NO_AUTO);
    expect(r.place).toEqual(empty);
    expect(r.choices.map((c) => c.district)).toContain("Gazipur");
    expect(r.choices.length).toBeGreaterThan(1);
  });

  it("follows the address while the values are its own, and clears them when it stops naming them", () => {
    const first = placeFromAddress("demra, dhaka", empty, NO_AUTO);
    const next = placeFromAddress("jatrabari, dhaka", first.place, first.auto);
    expect(next.place).toEqual({ district: "Dhaka", area: "Jatrabari" });
    const cleared = placeFromAddress("house 4 road 9", next.place, next.auto);
    expect(cleared.place).toEqual(empty);
  });

  it("never replaces what staff picked, and says when the address disagrees", () => {
    const picked = { district: "Dhaka", area: "Mirpur" };
    const r = placeFromAddress("house 4, demra, dhaka", picked, NO_AUTO);
    expect(r.place).toEqual(picked);
    expect(r.conflict).toEqual({ district: "Dhaka", area: "Demra" });

    const otherDistrict = placeFromAddress("college road, gazipur", { district: "Dhaka", area: "" }, NO_AUTO);
    expect(otherDistrict.place.district).toBe("Dhaka");
    expect(otherDistrict.conflict?.district).toBe("Gazipur");
  });

  it("reads the thana inside a district staff picked", () => {
    const r = placeFromAddress("bazar, kaliganj", { district: "Gazipur", area: "" }, NO_AUTO);
    expect(r.place).toEqual({ district: "Gazipur", area: "Kaliganj" });
    expect(r.auto).toEqual({ district: false, area: true });
  });
});

describe("tidyPhoneInput", () => {
  it("turns any way of writing a BD mobile into 01XXXXXXXXX", () => {
    for (const typed of ["+880 1712-345678", "০১৭১২৩৪৫৬৭৮", "8801712345678", "1712345678", "০১৭১২ ৩৪৫ ৬৭৮", "+88 01712 345678", "0088 01712345678"]) {
      expect(tidyPhoneInput(typed)).toBe("01712345678");
    }
  });

  it("keeps two numbers and half-typed numbers as typed, with English digits", () => {
    expect(tidyPhoneInput("01712345678, 01812345678")).toBe("01712345678, 01812345678");
    expect(tidyPhoneInput("০১৭১২৩")).toBe("017123");
  });
});
