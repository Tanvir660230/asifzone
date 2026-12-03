import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Order } from "@clothing-brand/shared";

// The Google Ads tag through the real lib/pixels/ layer: what reaches gtag's dataLayer, and when.

let config = { metaPixelId: "", tiktokPixelId: "", clarityId: "", googleAdsId: "AW-111", googleAdsPurchaseLabel: "buyLabel" };

vi.mock("../runtime-config", () => ({
  publicRuntimeConfig: () => config,
  apiBaseUrl: () => "https://shop.test",
}));
vi.mock("../store-config", () => ({ getStoreConfig: () => ({ currency: "BDT" }) }));

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
}

let scripts: string[];
let win: { dataLayer?: IArguments[] } & Record<string, unknown>;

async function loadPage(path = "/", consent: string | null = "granted") {
  vi.resetModules();
  scripts = [];
  win = {
    location: { pathname: path, href: `https://shop.test${path}` },
    localStorage: memoryStorage(consent ? { az_tracking_consent_v1: consent } : {}),
    sessionStorage: memoryStorage(),
  };
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", {
    createElement: () => ({}) as { src?: string },
    head: { appendChild: (el: { src: string }) => void scripts.push(el.src) },
  });
  return import("./index");
}

/** Every gtag call so far, as plain arrays. */
const calls = () => (win.dataLayer ?? []).map((args) => Array.from(args));
const events = () => calls().filter((c) => c[0] === "event");

const order = {
  orderNumber: "AZ-1001",
  status: "PENDING",
  paymentMethod: "COD",
  paymentStatus: "UNPAID",
  createdAt: new Date().toISOString(),
  customerName: "Md Rahim Uddin",
  customerEmail: " Rahim@Example.com ",
  customerPhone: "01712-345678",
  shippingDistrict: "Cox's Bazar",
  shippingDivision: "Chattogram",
  total: "1560",
  items: [{ variantId: "v1", productNameSnapshot: "Panjabi", quantity: 2, priceSnapshot: "750" }],
} as unknown as Order;

beforeEach(() => {
  vi.unstubAllGlobals();
  vi.spyOn(console, "info").mockImplementation(() => {});
  config = { metaPixelId: "", tiktokPixelId: "", clarityId: "", googleAdsId: "AW-111", googleAdsPurchaseLabel: "buyLabel" };
});

describe("Google Ads tag", () => {
  it("loads gtag.js once, without its own page view, and only after consent", async () => {
    let pixels = await loadPage("/", null);
    pixels.pixelPageView("/");
    expect(scripts).toEqual([]);

    pixels = await loadPage("/");
    pixels.pixelPageView("/");
    pixels.pixelPageView("/category/panjabi");
    expect(scripts).toEqual(["https://www.googletagmanager.com/gtag/js?id=AW-111"]);
    expect(calls()).toContainEqual(["config", "AW-111", { send_page_view: false, allow_enhanced_conversions: true }]);
    expect(events().filter((e) => e[1] === "page_view")).toHaveLength(2);
  });

  it("reports a purchase to the conversion action, once per order, with cart data", async () => {
    const pixels = await loadPage("/order-confirmation/AZ-1001");
    pixels.pixelPurchase(order);
    pixels.pixelPurchase(order);
    const purchases = events().filter((e) => e[1] === "purchase");
    expect(purchases).toHaveLength(1);
    expect(purchases[0]?.[2]).toMatchObject({
      send_to: "AW-111/buyLabel",
      transaction_id: "AZ-1001",
      value: 1560,
      currency: "BDT",
      items: [{ id: "v1", quantity: 2, price: 750 }],
    });
  });

  it("sends enhanced-conversion data before the purchase: email lowercased, phone in E.164", async () => {
    const pixels = await loadPage("/order-confirmation/AZ-1001");
    pixels.pixelPurchase(order);
    const all = calls();
    const setAt = all.findIndex((c) => c[0] === "set" && c[1] === "user_data");
    const purchaseAt = all.findIndex((c) => c[0] === "event" && c[1] === "purchase");
    expect(setAt).toBeGreaterThan(-1);
    expect(setAt).toBeLessThan(purchaseAt);
    expect(all[setAt]?.[2]).toEqual({
      email: "rahim@example.com",
      phone_number: "+8801712345678",
      address: { first_name: "Md", last_name: "Uddin", city: "Cox's Bazar", region: "Chattogram", country: "BD" },
    });
  });

  it("without a purchase label, still tags the purchase for audiences but sends it to no conversion action", async () => {
    config.googleAdsPurchaseLabel = "";
    const pixels = await loadPage("/order-confirmation/AZ-1001");
    pixels.pixelPurchase(order);
    expect(events().find((e) => e[1] === "purchase")?.[2]).toMatchObject({ send_to: "AW-111" });
  });

  it("offers every active variant of a viewed product for remarketing, matching the feed's rows", async () => {
    const pixels = await loadPage("/product/panjabi");
    pixels.pixelViewContent({ productId: "p1", productName: "Panjabi", price: 750, variantIds: ["v1", "v2"] });
    expect(events().find((e) => e[1] === "view_item")?.[2]).toMatchObject({
      send_to: "AW-111",
      items: [
        { id: "v1", item_group_id: "p1" },
        { id: "v2", item_group_id: "p1" },
      ],
    });
  });

  it("stays fully inert without a tag id", async () => {
    config.googleAdsId = "";
    const pixels = await loadPage("/");
    pixels.pixelPageView("/");
    pixels.pixelPurchase(order);
    expect(scripts).toEqual([]);
    expect(win.dataLayer).toBeUndefined();
  });
});
