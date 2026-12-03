import { describe, it, expect } from "vitest";
import { metaBrowserEventSchema } from "@clothing-brand/shared";
import { buildBrowserEvent } from "./browser-event";
import { metaContextFromRequest, sha256 } from "./capi";

const WEB = "https://asifzone.com";
const NOW = new Date("2026-10-21T10:00:00Z");

const input = (overrides: Record<string, unknown> = {}) =>
  metaBrowserEventSchema.parse({
    eventName: "InitiateCheckout",
    eventId: "ev_123",
    eventSourceUrl: `${WEB}/checkout`,
    customData: { currency: "BDT", value: 1500, content_type: "product", content_ids: ["v1"], num_items: 1 },
    ...overrides,
  });

describe("buildBrowserEvent", () => {
  it("is the browser event's server twin: same name and event_id, hashed identity, browser signals unhashed", () => {
    const event = buildBrowserEvent(input({ customer: { phone: "01712345678", fullName: "Md Rahim Uddin" } }), {
      context: { clientIpAddress: "203.0.113.9", clientUserAgent: "UA", fbp: "fb.1.1700000000000.1", fbc: "fb.1.1700000000000.IwAR0abc" },
      externalId: "cust_1",
      webOrigin: WEB,
      now: NOW,
    });

    expect(event).toEqual({
      event_name: "InitiateCheckout",
      event_id: "ev_123",
      event_time: Math.floor(NOW.getTime() / 1000),
      action_source: "website",
      event_source_url: `${WEB}/checkout`,
      user_data: {
        ph: [sha256("8801712345678")],
        fn: [sha256("md")],
        ln: [sha256("uddin")],
        country: [sha256("bd")],
        external_id: [sha256("cust_1")],
        client_ip_address: "203.0.113.9",
        client_user_agent: "UA",
        fbp: "fb.1.1700000000000.1",
        fbc: "fb.1.1700000000000.IwAR0abc",
      },
      custom_data: { currency: "BDT", value: 1500, content_type: "product", content_ids: ["v1"], num_items: 1 },
    });
  });

  it("sends an anonymous visitor with only the browser signals, and no empty custom_data", () => {
    const event = buildBrowserEvent(input({ eventName: "PageView", customData: {} }), {
      context: { clientUserAgent: "UA" },
      externalId: null,
      webOrigin: WEB,
      now: NOW,
    });
    expect(event!.user_data).toEqual({ client_user_agent: "UA" });
    expect("custom_data" in event!).toBe(false);
  });

  it("refuses a page that isn't this store's", () => {
    const ctx = { context: {}, externalId: null, webOrigin: WEB, now: NOW };
    expect(buildBrowserEvent(input({ eventSourceUrl: "https://evil.example/checkout" }), ctx)).toBeNull();
    expect(buildBrowserEvent(input({ eventSourceUrl: "https://asifzone.com.evil.example/" }), ctx)).toBeNull();
    expect(buildBrowserEvent(input({ eventSourceUrl: "not a url" }), ctx)).toBeNull();
    expect(buildBrowserEvent(input({ eventSourceUrl: `${WEB}/admin/orders` }), ctx)).toBeNull();
  });

  it("adds the store's own visitor id as a second external_id, so anonymous browsing still has a stable match key", () => {
    const event = buildBrowserEvent(input({ eventName: "ViewContent", customData: {} }), {
      context: { clientUserAgent: "UA", visitorId: "vis-0f8e2c1a" },
      externalId: "cust_1",
      webOrigin: WEB,
      now: NOW,
    });
    expect(event!.user_data.external_id).toEqual([sha256("cust_1"), sha256("vis-0f8e2c1a")]);
    const anonymous = buildBrowserEvent(input({ eventName: "PageView", customData: {} }), {
      context: { visitorId: "vis-0f8e2c1a" },
      externalId: null,
      webOrigin: WEB,
      now: NOW,
    });
    expect(anonymous!.user_data.external_id).toEqual([sha256("vis-0f8e2c1a")]);
  });

  it("builds the ad click id (fbc) from ?fbclid= on the page when the Pixel hasn't written its _fbc cookie yet", () => {
    const ctx = { context: {}, externalId: null, webOrigin: WEB, now: NOW };
    const event = buildBrowserEvent(input({ eventName: "PageView", customData: {}, eventSourceUrl: `${WEB}/lp/haven?fbclid=IwAR0xyz_123` }), ctx);
    expect(event!.user_data.fbc).toBe(`fb.1.${NOW.getTime()}.IwAR0xyz_123`);
    // The cookie, when there is one, wins (it carries the original click time).
    const withCookie = buildBrowserEvent(input({ eventName: "PageView", customData: {}, eventSourceUrl: `${WEB}/?fbclid=IwAR0xyz` }), {
      ...ctx,
      context: { fbc: "fb.1.1700000000000.IwAR0abc" },
    });
    expect(withCookie!.user_data.fbc).toBe("fb.1.1700000000000.IwAR0abc");
    // Junk is never forwarded.
    expect(buildBrowserEvent(input({ eventName: "PageView", customData: {}, eventSourceUrl: `${WEB}/?fbclid=%3Cscript%3E` }), ctx)!.user_data.fbc).toBeUndefined();
  });
});

describe("metaContextFromRequest", () => {
  it("reads the store's visitor cookie and drops anything that isn't one", () => {
    const req = (cookies: Record<string, unknown>) => ({ cookies, ip: "203.0.113.9", get: () => "UA" }) as never;
    expect(metaContextFromRequest(req({ az_visitor: "3f1c9a2e-5b7d-4e1a-9c3b-2d4e6f8a0b1c" })).visitorId).toBe("3f1c9a2e-5b7d-4e1a-9c3b-2d4e6f8a0b1c");
    expect(metaContextFromRequest(req({ az_visitor: "<script>" })).visitorId).toBeUndefined();
    expect(metaContextFromRequest(req({})).visitorId).toBeUndefined();
  });
});

describe("metaBrowserEventSchema", () => {
  it("never relays Purchase (the API sends that from the order) or parameters the Pixel doesn't build", () => {
    expect(metaBrowserEventSchema.safeParse({ eventName: "Purchase", eventId: "x", eventSourceUrl: WEB }).success).toBe(false);
    expect(
      metaBrowserEventSchema.safeParse({ eventName: "PageView", eventId: "x", eventSourceUrl: WEB, customData: { em: "a@b.com" } }).success,
    ).toBe(false);
  });

  it("accepts Lead (an incomplete order: the shopper typed a valid phone)", () => {
    expect(metaBrowserEventSchema.safeParse({ eventName: "Lead", eventId: "x", eventSourceUrl: WEB, customData: { content_type: "product", content_ids: ["v1"] } }).success).toBe(true);
  });
});
