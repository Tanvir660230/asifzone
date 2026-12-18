import { describe, it, expect } from "vitest";
import { resolveOrderSource, orderSourceLabel } from "@clothing-brand/shared";

describe("resolveOrderSource", () => {
  it("a website order takes its visit's credited channel, with the ad's campaign and content", () => {
    const s = resolveOrderSource({
      visit: { channel: "facebook", paid: true, reattributed: false, utmCampaign: "web_purchase_newvideos", utmContent: "fs_e2_water", landingPath: "/lp/haven-full-sleeve?utm_source=facebook" },
    });
    expect(s).toEqual({
      via: "website",
      channel: "facebook",
      paid: true,
      campaign: "web_purchase_newvideos",
      content: "fs_e2_water",
      landingPath: "/lp/haven-full-sleeve",
      reattributed: false,
    });
  });

  it("a visit credited to an earlier session keeps no campaign (the tags belong to the ordering session, not that one)", () => {
    const s = resolveOrderSource({ visit: { channel: "tiktok", paid: true, reattributed: true, utmCampaign: "x", utmContent: "y", landingPath: "/" } });
    // Nor its landing page: that was the ordering visit's page, never the one the TikTok ad sent them to.
    expect(s).toMatchObject({ channel: "tiktok", paid: true, reattributed: true, campaign: null, content: null, landingPath: null });
  });

  it("a website order with no pageview falls back to the ad click ids saved with the order", () => {
    expect(resolveOrderSource({ sessionId: "s", clickIds: { ttclid: true } })).toMatchObject({ via: "website", channel: "tiktok", paid: true });
    expect(resolveOrderSource({ sessionId: "s", clickIds: { gclid: true } })).toMatchObject({ via: "website", channel: "google", paid: true });
    expect(resolveOrderSource({ sessionId: "s", clickIds: { fbc: true } })).toMatchObject({ via: "website", channel: "facebook", paid: false });
  });

  it("a website order with no pageview and no click id is not known (Traffic files it under 'No website visit' too)", () => {
    expect(resolveOrderSource({ sessionId: "s" })).toBeNull();
    expect(resolveOrderSource({ sessionId: "s", clickIds: {} })).toBeNull();
    // …and what the customer told staff still counts.
    expect(resolveOrderSource({ sessionId: "s", heardFrom: "TIKTOK" })).toMatchObject({ via: "told", channel: "tiktok" });
  });

  it("a website contact form is not a chat app or direct traffic: not known", () => {
    expect(resolveOrderSource({ conversationChannel: "WEB_FORM" })).toBeNull();
  });

  it("a staff-entered order uses what the customer said, before the chat it was typed from", () => {
    expect(resolveOrderSource({ heardFrom: "TIKTOK", conversationChannel: "WHATSAPP" })).toMatchObject({ via: "told", channel: "tiktok", paid: false });
    expect(resolveOrderSource({ heardFrom: "FRIEND" })).toMatchObject({ via: "told", channel: "friend" });
    expect(resolveOrderSource({ heardFrom: "REPEAT" })).toMatchObject({ via: "told", channel: "repeat" });
  });

  it("a chat order with no stated source is the chat's app", () => {
    expect(resolveOrderSource({ conversationChannel: "WHATSAPP" })).toMatchObject({ via: "chat", channel: "whatsapp" });
    expect(resolveOrderSource({ conversationChannel: "MESSENGER" })).toMatchObject({ via: "chat", channel: "messenger" });
    expect(resolveOrderSource({ conversationChannel: "FB_COMMENT" })).toMatchObject({ via: "chat", channel: "facebook" });
    expect(resolveOrderSource({ conversationChannel: "INSTAGRAM" })).toMatchObject({ via: "chat", channel: "instagram" });
  });

  it("nothing known: null, never a guess", () => {
    expect(resolveOrderSource({})).toBeNull();
    expect(resolveOrderSource({ heardFrom: "nonsense" })).toBeNull();
  });
});

describe("orderSourceLabel", () => {
  it("says the channel, ad or not, and how we know", () => {
    expect(orderSourceLabel({ via: "website", channel: "facebook", paid: true })).toBe("Facebook ad");
    expect(orderSourceLabel({ via: "website", channel: "google", paid: false })).toBe("Google");
    expect(orderSourceLabel({ via: "chat", channel: "whatsapp", paid: false })).toBe("WhatsApp chat");
    expect(orderSourceLabel({ via: "told", channel: "tiktok", paid: false })).toBe("TikTok (customer said)");
    expect(orderSourceLabel({ via: "told", channel: "friend", paid: false })).toBe("Friend or family (customer said)");
  });
});
