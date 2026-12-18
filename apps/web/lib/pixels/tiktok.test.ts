import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Order } from "@clothing-brand/shared";

// The TikTok pixel through the real lib/pixels/ layer: which events reach ttq.

let config = { metaPixelId: "", tiktokPixelId: "CPIXEL123", clarityId: "", googleAdsId: "" };

vi.mock("../runtime-config", () => ({
  publicRuntimeConfig: () => config,
  apiBaseUrl: () => "https://shop.test",
}));
vi.mock("../store-config", () => ({ getStoreConfig: () => ({ currency: "BDT" }) }));

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
}

let win: { ttq?: unknown[] } & Record<string, unknown>;

async function loadPage(path = "/") {
  vi.resetModules();
  win = {
    location: { pathname: path, href: `https://shop.test${path}`, search: "", protocol: "https:" },
    localStorage: memoryStorage({ az_tracking_consent_v1: "granted" }),
    sessionStorage: memoryStorage(),
  };
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", { cookie: "", createElement: () => ({}), head: { appendChild: () => {} } });
  return import("./index");
}

/** The events tracked so far, as [name, properties, options], once the identify/track chain has run. */
async function tracked() {
  await new Promise((r) => setTimeout(r, 20));
  return ((win.ttq ?? []) as unknown[][]).filter((c) => c[0] === "track").map((c) => c.slice(1));
}

const order = {
  orderNumber: "TH-1001",
  status: "PENDING",
  paymentMethod: "COD",
  paymentStatus: "UNPAID",
  createdAt: new Date().toISOString(),
  customerName: "Md Rahim Uddin",
  customerPhone: "01712-345678",
  total: "1560",
  items: [{ variantId: "v1", productNameSnapshot: "Panjabi", quantity: 2, priceSnapshot: "750" }],
} as unknown as Order;

beforeEach(() => {
  vi.unstubAllGlobals();
  config = { metaPixelId: "", tiktokPixelId: "CPIXEL123", clarityId: "", googleAdsId: "" };
});

describe("TikTok pixel", () => {
  it("reports a new order as PlaceAnOrder; the Purchase is sent by the API on confirm", async () => {
    const pixels = await loadPage("/order-confirmation/TH-1001");
    pixels.pixelPurchase(order);
    const events = await tracked();
    expect(events.map((e) => e[0])).toEqual(["PlaceAnOrder"]);
    expect(events[0]![1]).toMatchObject({ order_id: "TH-1001", value: 1560, currency: "BDT", content_type: "product" });
    expect(events[0]![2]).toEqual({ event_id: "purchase_TH-1001" });
  });
});
