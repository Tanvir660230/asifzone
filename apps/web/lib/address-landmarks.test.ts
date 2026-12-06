import { describe, expect, it } from "vitest";
import { checkoutDistrict, guessDistrictFromAddress } from "@clothing-brand/shared";

const district = (text: string) => guessDistrictFromAddress(text)?.district ?? null;

describe("guessDistrictFromAddress — places and typos from real orders that carried no district", () => {
  it("reads a mistyped Dhaka", () => {
    expect(district("House 4, Lake view lane, dhakq")).toBe("Dhaka");
    expect(district("House 4, Lake view lane, Dhka")).toBe("Dhaka");
  });

  it("reads well-known places that are not thanas, in English and Bangla", () => {
    expect(district("House 9, Green Road")).toBe("Dhaka");
    expect(district("বাইপাইল বাসস্ট্যান্ড")).toBe("Dhaka");
    expect(district("Dholaipar, 2 no goli")).toBe("Dhaka");
    expect(district("Tongi college gate")).toBe("Gazipur");
    expect(district("টঙ্গী কলেজ গেট")).toBe("Gazipur");
  });

  it("a landmark never beats a written district or thana", () => {
    expect(district("Green Road, Rajshahi")).toBe("Rajshahi");
    expect(district("Green road, Gobindaganj")).toBe("Gaibandha");
    expect(district("Tongi, Gazipur, Dhaka")).toBe("Gazipur");
  });

  it("matches whole words only", () => {
    expect(district("টঙ্গীবাড়ী বাজার")).not.toBe("Gazipur");
    expect(district("Evergreen roadside shop")).toBeNull();
    expect(checkoutDistrict({ shippingAddressLine: "Post office lane" }).unknown).toBe(true);
  });
});
