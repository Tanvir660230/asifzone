import { describe, expect, it } from "vitest";
import { manifestIcons, touchIconUrl } from "./app-icons";
import { fullAddressLines } from "./store-identity";

const FAVICON = "/uploads/branding/91b4e2a3-favicon.png";

describe("store icons", () => {
  it("links the iPhone icon with the favicon's id, and the built-in one without a favicon", () => {
    expect(touchIconUrl(FAVICON)).toBe("/api/settings/app-icon/touch-180.png?v=91b4e2a3");
    expect(touchIconUrl(null)).toBe("/apple-icon.png");
  });

  it("gives Android a maskable icon in both sizes", () => {
    const maskable = manifestIcons(FAVICON).filter((i) => i.purpose === "maskable");
    expect(maskable.map((i) => i.sizes)).toEqual(["192x192", "512x512"]);
    expect(manifestIcons(null)).toEqual([{ src: "/icon.png", sizes: "512x512", type: "image/png", purpose: "any" }]);
  });
});

describe("fullAddressLines", () => {
  const base = { storeName: "S", legalName: null, addressLine: "1 Road", addressPostalCode: "1361", addressCountry: "BD", legalJurisdiction: null };
  it("writes a city and a division of the same name once", () => {
    expect(fullAddressLines({ ...base, addressCity: "Dhaka", addressRegion: "Dhaka" })).toEqual(["1 Road", "Dhaka, 1361", "Bangladesh"]);
  });
  it("keeps both when they differ", () => {
    expect(fullAddressLines({ ...base, addressCity: "Savar", addressRegion: "Dhaka" })[1]).toBe("Savar, Dhaka, 1361");
  });
});
