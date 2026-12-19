import { describe, it, expect } from "vitest";
import { parseMetaWebhook } from "./meta-webhook.parse";
import * as fx from "./meta-webhook.fixtures";

const ids = { pageId: fx.PAGE_ID, igAccountId: fx.IG_ACCOUNT_ID };
const parse = (body: unknown) => parseMetaWebhook(body, ids);

describe("parseMetaWebhook — WhatsApp", () => {
  it("a text message is one IN event with the sender's name and local phone", () => {
    expect(parse(fx.waText())).toEqual([
      {
        channel: "WHATSAPP",
        direction: "IN",
        threadId: "8801812345678",
        externalId: "wamid.HBgNODgwMTgxMjM0NTY3OBUCABIYFjNFQjBDMEE5RTI1",
        name: "Rahim Uddin",
        phone: "01812345678",
        body: "Bhai ei panjabi tar dam koto?",
        at: new Date(1_760_700_000 * 1000),
      },
    ]);
  });

  it("a number outside Bangladesh keeps its international form", () => {
    expect(parse(fx.waText({ waId: "971501234567" }))[0]).toMatchObject({ threadId: "971501234567", phone: "+971501234567" });
  });

  it("media becomes a readable placeholder, keeping a caption", () => {
    expect(parse(fx.waImage("eta ache?"))[0]!.body).toBe("[Photo] eta ache?");
    expect(parse(fx.waImage())[0]!.body).toBe("[Photo]");
    expect(parse(fx.waAudio())[0]!.body).toBe("[Voice message]");
  });

  it("delivery statuses carry no message", () => {
    expect(parse(fx.waStatus())).toEqual([]);
  });

  it("a reply sent from the WhatsApp Business app is an OUT echo on the customer's thread", () => {
    expect(parse(fx.waEcho())).toEqual([
      expect.objectContaining({ channel: "WHATSAPP", direction: "OUT", threadId: "8801812345678", externalId: "wamid.ECHO1", body: "Vai 1450 taka, size M/L ache" }),
    ]);
  });
});

describe("parseMetaWebhook — WhatsApp history sync", () => {
  it("each message is historical, the customer's IN and the business's OUT, media as a placeholder", () => {
    const events = parse(fx.waHistory());
    expect(events.map((e) => [e.direction, e.body, e.historical, e.threadId])).toEqual([
      ["IN", "Panjabi ta ki ache?", true, "8801812345678"],
      ["OUT", "Ji ache, 1450 taka", true, "8801812345678"],
      ["IN", "[Media]", true, "8801812345678"],
    ]);
    expect(events[0]).toMatchObject({ phone: "01812345678", at: new Date(1_752_000_000 * 1000) });
  });

  it("history the business declined to share carries no messages", () => {
    expect(parse(fx.waHistoryDeclined())).toEqual([]);
  });
});

describe("parseMetaWebhook — Messenger", () => {
  it("a text message is IN on the sender's PSID", () => {
    expect(parse(fx.messengerText())).toEqual([
      { channel: "MESSENGER", direction: "IN", threadId: "7001002003004005", externalId: "m_MSG1", name: null, phone: null, body: "Price koto?", at: new Date(1_760_700_000_000) },
    ]);
  });

  it("a sticker is a placeholder", () => {
    expect(parse(fx.messengerSticker())[0]!.body).toBe("[Sticker]");
  });

  it("an echo is OUT on the recipient's PSID", () => {
    expect(parse(fx.messengerEcho())[0]).toMatchObject({ direction: "OUT", threadId: "7001002003004005", externalId: "m_ECHO1" });
  });

  it("delivery and read receipts carry no message", () => {
    expect(parse(fx.messengerDeliveryAndRead())).toEqual([]);
  });
});

describe("parseMetaWebhook — Instagram", () => {
  it("a DM is IN on channel INSTAGRAM", () => {
    expect(parse(fx.instagramText())[0]).toMatchObject({ channel: "INSTAGRAM", direction: "IN", threadId: "9001002003004005", body: "Delivery charge koto?" });
  });

  it("an echo from our own account is OUT", () => {
    expect(parse(fx.instagramEcho())[0]).toMatchObject({ channel: "INSTAGRAM", direction: "OUT", threadId: "9001002003004005" });
  });
});

describe("parseMetaWebhook — Facebook comments", () => {
  it("a new top-level comment is its own thread on the post", () => {
    expect(parse(fx.feedComment())).toEqual([
      {
        channel: "FB_COMMENT",
        direction: "IN",
        threadId: "888000111_222333444|5001002003004005",
        externalId: "888000111_222333444",
        name: "Karim Ahmed",
        phone: null,
        body: "price?",
        at: new Date(1_760_700_000 * 1000),
        postId: `${fx.PAGE_ID}_888000111`,
      },
    ]);
  });

  it("the commenter's own reply under their comment joins their thread", () => {
    expect(parse(fx.feedComment({ commentId: "888000111_999", parentId: "888000111_222333444" }))[0]).toMatchObject({
      threadId: "888000111_222333444|5001002003004005",
      externalId: "888000111_999",
    });
  });

  it("someone else replying under that comment is a different customer's thread", () => {
    expect(parse(fx.feedComment({ commentId: "888000111_998", parentId: "888000111_222333444", fromId: "5009" }))[0]).toMatchObject({
      threadId: "888000111_222333444|5009",
    });
  });

  it("the Page's own comments, edits and removals are ignored", () => {
    expect(parse(fx.feedComment({ fromId: fx.PAGE_ID }))).toEqual([]);
    expect(parse(fx.feedComment({ verb: "remove" }))).toEqual([]);
    expect(parse(fx.feedComment({ verb: "edited" }))).toEqual([]);
  });
});

describe("parseMetaWebhook — only this store's assets", () => {
  it("events for another Page, Instagram account or WhatsApp number on the same Meta app are skipped", () => {
    const other = { pageId: "999", igAccountId: "888", waPhoneNumberId: "777" };
    expect(parseMetaWebhook(fx.messengerText(), other)).toEqual([]);
    expect(parseMetaWebhook(fx.feedComment(), other)).toEqual([]);
    expect(parseMetaWebhook(fx.instagramText(), other)).toEqual([]);
    expect(parseMetaWebhook(fx.waText(), other)).toEqual([]);
    expect(parseMetaWebhook(fx.waText(), { ...ids, waPhoneNumberId: fx.WA_PHONE_NUMBER_ID })).toHaveLength(1);
  });
});

describe("parseMetaWebhook — anything else", () => {
  it.each([{}, null, "x", 42, { object: "user", entry: [] }, { object: "page", entry: [{ messaging: [{ nonsense: true }] }] }, { object: "whatsapp_business_account", entry: [{ changes: [{ value: null }] }] }])(
    "never throws: %j",
    (body) => {
      expect(parse(body)).toEqual([]);
    },
  );
});

describe("parseMetaWebhook — the ad behind a chat", () => {
  it("a click-to-WhatsApp message keeps the ad id and the click id", () => {
    const body = fx.waText() as unknown as { entry: Array<{ changes: Array<{ value: { messages: Array<Record<string, unknown>> } }> }> };
    body.entry[0]!.changes[0]!.value.messages[0]!.referral = { source_type: "ad", source_id: "120210000000001", ctwa_clid: "ARAkLkA8rmlFeiCktEJQ" };
    expect(parse(body)[0]).toMatchObject({ referral: { adId: "120210000000001", ctwaClid: "ARAkLkA8rmlFeiCktEJQ" } });
  });

  it("a click-to-Messenger message keeps the ad id; an ordinary one has no referral", () => {
    const body = fx.messengerText() as unknown as { entry: Array<{ messaging: Array<Record<string, unknown>> }> };
    body.entry[0]!.messaging[0]!.referral = { source: "ADS", type: "OPEN_THREAD", ad_id: "120210000000002" };
    expect(parse(body)[0]).toMatchObject({ referral: { adId: "120210000000002", ctwaClid: null } });
    expect(parse(fx.messengerText())[0]).not.toHaveProperty("referral");
  });

  it("an ice-breaker tap is the customer's message, with the ad that opened the chat", () => {
    expect(parse(fx.messengerPostback({ adId: "120210000000004" }))).toEqual([
      {
        channel: "MESSENGER",
        direction: "IN",
        threadId: "7001002003004005",
        externalId: "m_POSTBACK1",
        name: null,
        phone: null,
        body: "দাম কত?",
        at: new Date(1_760_700_000_200),
        referral: { adId: "120210000000004", ctwaClid: null },
      },
    ]);
    expect(parse(fx.messengerPostback())[0]).not.toHaveProperty("referral");
  });

  it("a returning customer's ad click (messaging_referrals) is a referral with no message", () => {
    expect(parse(fx.messengerAdReferral({ adId: "120210000000005" }))).toEqual([
      {
        channel: "MESSENGER",
        direction: "IN",
        threadId: "7001002003004005",
        externalId: "referral:7001002003004005:1760700000300",
        name: null,
        phone: null,
        body: "",
        at: new Date(1_760_700_000_300),
        referral: { adId: "120210000000005", ctwaClid: null },
        referralOnly: true,
      },
    ]);
  });

  it("a referral from a shortlink (not an ad) is not an ad", () => {
    const body = fx.messengerText() as unknown as { entry: Array<{ messaging: Array<Record<string, unknown>> }> };
    body.entry[0]!.messaging[0]!.referral = { source: "SHORTLINK", ref: "promo" };
    expect(parse(body)[0]).not.toHaveProperty("referral");
  });
});
