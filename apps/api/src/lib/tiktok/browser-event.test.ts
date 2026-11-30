import { describe, it, expect } from "vitest";
import { metaBrowserEventSchema } from "@clothing-brand/shared";
import { sha256 } from "../meta/capi";
import { buildTikTokBrowserEvent } from "./browser-event";

const WEB = "https://tahafi.com";
const NOW = new Date("2026-11-30T03:00:00Z");
const base = { externalId: null, webOrigin: WEB, now: NOW };

const input = (overrides: Record<string, unknown> = {}) =>
  metaBrowserEventSchema.parse({
    eventName: "AddToCart",
    eventId: "ev_42",
    eventSourceUrl: `${WEB}/product/haven-sleeveless-jacket`,
    customData: {
      currency: "BDT",
      value: 2780,
      content_type: "product",
      content_ids: ["var_l"],
      contents: [{ id: "var_l", quantity: 2, item_price: 1390 }],
      num_items: 2,
      content_name: "Haven Sleeveless Jacket",
    },
    ...overrides,
  });

describe("buildTikTokBrowserEvent", () => {
  it("is the TikTok pixel event's server twin: same name and event_id, hashed identity, TikTok's own ids unhashed", () => {
    const event = buildTikTokBrowserEvent(input({ customer: { phone: "01712345678", email: " Rahim@Example.com " } }), {
      ...base,
      context: { clientIpAddress: "203.0.113.9", clientUserAgent: "UA", ttp: "01ABCDEFGH_.tt.1", ttclid: "E.C.P.abcdefgh", visitorId: "vis-0f8e2c1a" },
    });
    expect(event).toEqual({
      event: "AddToCart",
      event_time: Math.floor(NOW.getTime() / 1000),
      event_id: "ev_42",
      user: {
        email: sha256("rahim@example.com"),
        phone: sha256("+8801712345678"),
        external_id: sha256("vis-0f8e2c1a"),
        ip: "203.0.113.9",
        user_agent: "UA",
        ttp: "01ABCDEFGH_.tt.1",
        ttclid: "E.C.P.abcdefgh",
      },
      page: { url: `${WEB}/product/haven-sleeveless-jacket` },
      properties: {
        currency: "BDT",
        value: 2780,
        content_type: "product",
        contents: [{ content_id: "var_l", content_type: "product", content_name: "Haven Sleeveless Jacket", quantity: 2, price: 1390 }],
      },
    });
  });

  it("ViewContent names the product (product_group), as the browser pixel does", () => {
    const event = buildTikTokBrowserEvent(
      input({ eventName: "ViewContent", customData: { currency: "BDT", value: 1390, content_type: "product_group", content_ids: ["prod_1"], content_name: "Haven" } }),
      { ...base, context: {} },
    );
    expect(event!.properties).toEqual({
      currency: "BDT",
      value: 1390,
      content_type: "product_group",
      contents: [{ content_id: "prod_1", content_type: "product_group", content_name: "Haven", quantity: 1, price: 1390 }],
    });
  });

  it("carries the search text, and a Lead with the items the shopper was ordering", () => {
    expect(buildTikTokBrowserEvent(input({ eventName: "Search", customData: { search_string: "jacket" } }), { ...base, context: {} })!.properties).toEqual({ search_string: "jacket" });
    const lead = buildTikTokBrowserEvent(input({ eventName: "Lead", customData: { content_type: "product", content_ids: ["var_l", "var_xl"] } }), { ...base, context: {} });
    expect(lead!.event).toBe("Lead");
    expect(lead!.properties).toEqual({ content_type: "product", contents: [{ content_id: "var_l", content_type: "product" }, { content_id: "var_xl", content_type: "product" }] });
  });

  it("falls back to the signed-in customer's id, and to ?ttclid= on the page when the cookie isn't there yet", () => {
    const event = buildTikTokBrowserEvent(input({ eventSourceUrl: `${WEB}/lp/haven?ttclid=E.C.P.zyxwvuts` }), { ...base, externalId: "cust_9", context: {} });
    expect(event!.user).toEqual({ external_id: sha256("cust_9"), ttclid: "E.C.P.zyxwvuts" });
  });

  it("skips PageView (TikTok's page() has no event id to pair with) and refuses a page that isn't this store's", () => {
    expect(buildTikTokBrowserEvent(input({ eventName: "PageView", customData: {} }), { ...base, context: {} })).toBeNull();
    expect(buildTikTokBrowserEvent(input({ eventSourceUrl: "https://evil.example/x" }), { ...base, context: {} })).toBeNull();
    expect(buildTikTokBrowserEvent(input({ eventSourceUrl: `${WEB}/admin/orders` }), { ...base, context: {} })).toBeNull();
  });
});
