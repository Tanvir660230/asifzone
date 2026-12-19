import { phoneFromInternationalDigits } from "@clothing-brand/shared";

/** One customer message (IN) or one reply sent outside the Inbox (OUT echo), read from a Meta webhook. */
export interface InboundEvent {
  channel: "WHATSAPP" | "MESSENGER" | "INSTAGRAM" | "FB_COMMENT";
  direction: "IN" | "OUT";
  /** WhatsApp: the customer's wa_id; Messenger: PSID; Instagram: IGSID; comments: "<top-level comment id>|<author id>". */
  threadId: string;
  /** wamid / mid / comment id — the same message delivered twice has the same id. */
  externalId: string;
  name: string | null;
  /** WhatsApp only: "01XXXXXXXXX" for a Bangladeshi number, "+<digits>" otherwise. */
  phone: string | null;
  body: string;
  at: Date;
  postId?: string;
  /** An old message imported once (WhatsApp history sync, Messenger/Instagram import) — stored for context only:
   * it neither reopens a thread nor wakes the AI. */
  historical?: true;
  /** The ad that opened (or re-opened) the chat — click-to-WhatsApp / click-to-Messenger. WhatsApp also gives the click
   * id (ctwa_clid) Meta matches a later Purchase to. */
  referral?: { adId: string | null; ctwaClid: string | null };
  /** Messenger `messaging_referrals`: a customer who already has a thread came back through an ad, with no message
   * yet. Only the thread's ad is updated; nothing is stored as a message. */
  referralOnly?: true;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : typeof v === "number" ? String(v) : null);

const PLACEHOLDER: Record<string, string> = {
  image: "[Photo]",
  video: "[Video]",
  audio: "[Voice message]",
  sticker: "[Sticker]",
  document: "[File]",
  file: "[File]",
  location: "[Location]",
  contacts: "[Contact card]",
  reel: "[Reel]",
  ig_reel: "[Reel]",
  share: "[Shared post]",
  story_mention: "[Story mention]",
};

/** This store's own Meta assets. One Meta app can serve several Pages / numbers (e.g. both stores), so an event for an
 * asset that isn't this store's is skipped. An id left blank (not configured) accepts its kind of event. */
export interface StoreAssets {
  pageId: string;
  igAccountId: string;
  waPhoneNumberId?: string;
}

const mine = (configured: string | undefined, seen: unknown) => !configured || str(seen) === configured;

/** Parses one Meta webhook body (WhatsApp Cloud API, Messenger, Instagram, Page feed) into events. Never throws: anything
 * it does not recognise — statuses, receipts, reactions, edits, the Page's own comments — is skipped. */
export function parseMetaWebhook(body: unknown, ids: StoreAssets): InboundEvent[] {
  if (!isObj(body)) return [];
  const events: InboundEvent[] = [];
  for (const entry of arr(body.entry)) {
    if (!isObj(entry)) continue;
    if (body.object === "whatsapp_business_account") {
      for (const change of arr(entry.changes)) {
        if (!isObj(change) || !isObj(change.value)) continue;
        if (!mine(ids.waPhoneNumberId, isObj(change.value.metadata) ? change.value.metadata.phone_number_id : undefined)) continue;
        events.push(...whatsApp(change.field, change.value));
      }
    } else if (body.object === "page") {
      if (!mine(ids.pageId, entry.id)) continue;
      for (const m of arr(entry.messaging)) {
        const e = directMessage("MESSENGER", m, ids.pageId);
        if (e) events.push(e);
      }
      for (const change of arr(entry.changes)) {
        const e = isObj(change) && change.field === "feed" && isObj(change.value) ? feedComment(change.value, ids.pageId) : null;
        if (e) events.push(e);
      }
    } else if (body.object === "instagram") {
      if (!mine(ids.igAccountId, entry.id)) continue;
      for (const m of arr(entry.messaging)) {
        const e = directMessage("INSTAGRAM", m, ids.igAccountId);
        if (e) events.push(e);
      }
    }
  }
  return events;
}

const whatsAppPhone = phoneFromInternationalDigits;

function whatsAppBody(m: Obj): string | null {
  const type = str(m.type);
  if (!type) return null;
  if (type === "text") return isObj(m.text) ? str(m.text.body) : null;
  if (type === "button") return isObj(m.button) ? str(m.button.text) : null;
  if (type === "interactive" && isObj(m.interactive)) {
    const reply = m.interactive.button_reply ?? m.interactive.list_reply;
    return isObj(reply) ? str(reply.title) : null;
  }
  const placeholder = PLACEHOLDER[type];
  if (!placeholder) return null; // reaction, revoke, edit, system, unsupported…
  const media = m[type];
  const caption = isObj(media) ? str(media.caption) : null;
  return caption ? `${placeholder} ${caption}` : placeholder;
}

function whatsApp(field: unknown, value: Obj): InboundEvent[] {
  const events: InboundEvent[] = [];
  if (field === "messages") {
    const names = new Map<string, string>();
    for (const c of arr(value.contacts)) {
      if (isObj(c) && isObj(c.profile) && str(c.wa_id) && str(c.profile.name)) names.set(str(c.wa_id)!, str(c.profile.name)!);
    }
    for (const m of arr(value.messages)) {
      if (!isObj(m)) continue;
      const from = str(m.from);
      const id = str(m.id);
      const text = whatsAppBody(m);
      if (!from || !id || text === null) continue;
      const referral = whatsAppReferral(m.referral);
      events.push({ channel: "WHATSAPP", direction: "IN", threadId: from, externalId: id, name: names.get(from) ?? null, phone: whatsAppPhone(from), body: text, at: seconds(m.timestamp), ...(referral ? { referral } : {}) });
    }
  } else if (field === "smb_message_echoes") {
    for (const m of arr(value.message_echoes)) {
      if (!isObj(m)) continue;
      const to = str(m.to);
      const id = str(m.id);
      const text = whatsAppBody(m);
      if (!to || !id || text === null) continue;
      events.push({ channel: "WHATSAPP", direction: "OUT", threadId: to, externalId: id, name: null, phone: whatsAppPhone(to), body: text, at: seconds(m.timestamp) });
    }
  } else if (field === "history") {
    // Coexistence: the WhatsApp Business app's last 180 days, once, in chunks (any order, possibly thousands of messages).
    // A thread's id is the customer's number; a message from anyone else is the business's own (sent from the phone).
    for (const chunk of arr(value.history)) {
      if (!isObj(chunk)) continue;
      for (const thread of arr(chunk.threads)) {
        if (!isObj(thread)) continue;
        const customer = str(thread.id);
        if (!customer) continue;
        for (const m of arr(thread.messages)) {
          if (!isObj(m)) continue;
          const id = str(m.id);
          const text = m.type === "media_placeholder" ? "[Media]" : whatsAppBody(m);
          if (!id || text === null) continue;
          const fromCustomer = str(m.from) === customer;
          events.push({
            channel: "WHATSAPP",
            direction: fromCustomer ? "IN" : "OUT",
            threadId: customer,
            externalId: id,
            name: null,
            phone: whatsAppPhone(customer),
            body: text,
            at: seconds(m.timestamp),
            historical: true,
          });
        }
      }
    }
  }
  return events;
}

/** Messenger and Instagram share the Send/Receive API shape. */
function directMessage(channel: "MESSENGER" | "INSTAGRAM", item: unknown, ownId: string): InboundEvent | null {
  if (!isObj(item) || !isObj(item.sender) || !isObj(item.recipient)) return null;
  if (!isObj(item.message)) return postbackOrReferral(channel, item, ownId);
  const message = item.message;
  const mid = str(message.mid);
  const sender = str(item.sender.id);
  const recipient = str(item.recipient.id);
  if (!mid || !sender || !recipient) return null;
  if (message.is_deleted === true || message.is_unsupported === true) return null;
  const echo = message.is_echo === true || sender === ownId;
  let text = str(message.text);
  if (!text) {
    const first = arr(message.attachments)[0];
    if (message.sticker_id !== undefined) text = PLACEHOLDER.sticker!;
    else if (isObj(first)) text = PLACEHOLDER[str(first.type) ?? ""] ?? "[Attachment]";
  }
  if (!text) return null;
  const referral = echo ? null : messengerReferral(item.referral ?? message.referral);
  return {
    ...(referral ? { referral } : {}),
    channel,
    direction: echo ? "OUT" : "IN",
    threadId: echo ? recipient : sender,
    externalId: mid,
    name: null,
    phone: null,
    body: text,
    at: new Date(typeof item.timestamp === "number" ? item.timestamp : Date.now()),
  };
}

/** A button tap (welcome message / ice breaker — how most click-to-Messenger ad chats start) is the customer's message,
 * its button title the text. A bare referral (`messaging_referrals`) is a returning customer's ad click. Both carry
 * the ad that opened the chat; Meta sends them only when the Page is subscribed to messaging_postbacks /
 * messaging_referrals. */
function postbackOrReferral(channel: "MESSENGER" | "INSTAGRAM", item: Obj, ownId: string): InboundEvent | null {
  const sender = str((item.sender as Obj).id);
  if (!sender || sender === ownId) return null;
  const at = new Date(typeof item.timestamp === "number" ? item.timestamp : Date.now());
  const base = { channel, direction: "IN" as const, threadId: sender, name: null, phone: null, at };
  if (isObj(item.postback)) {
    const title = str(item.postback.title);
    if (!title) return null;
    const referral = messengerReferral(item.postback.referral);
    return { ...base, externalId: str(item.postback.mid) ?? `postback:${sender}:${at.getTime()}`, body: title, ...(referral ? { referral } : {}) };
  }
  const referral = messengerReferral(item.referral);
  if (!referral) return null;
  return { ...base, externalId: `referral:${sender}:${at.getTime()}`, body: "", referral, referralOnly: true };
}

function feedComment(value: Obj, pageId: string): InboundEvent | null {
  if (value.item !== "comment" || value.verb !== "add") return null;
  const from = isObj(value.from) ? value.from : null;
  const commentId = str(value.comment_id);
  const postId = str(value.post_id);
  const text = str(value.message);
  if (!from || !commentId || !postId || !text || str(from.id) === pageId) return null;
  const parent = str(value.parent_id);
  const top = parent && parent !== postId ? parent : commentId;
  return {
    channel: "FB_COMMENT",
    direction: "IN",
    // One thread per person under one top-level comment: someone else replying under it is a different customer.
    // Replies go to the person's latest comment in the thread (its message's externalId).
    threadId: `${top}|${str(from.id)}`,
    externalId: commentId,
    name: str(from.name),
    phone: null,
    body: text,
    at: seconds(value.created_time),
    postId,
  };
}

/** WhatsApp Cloud API: messages[].referral on the first message after a click-to-WhatsApp ad. */
function whatsAppReferral(v: unknown): InboundEvent["referral"] | null {
  if (!isObj(v)) return null;
  const ctwaClid = str(v.ctwa_clid);
  const adId = str(v.source_type) === "ad" ? str(v.source_id) : null;
  return ctwaClid || adId ? { adId, ctwaClid } : null;
}

/** Messenger: the referral on a message that came from a click-to-Messenger ad (source ADS). */
function messengerReferral(v: unknown): InboundEvent["referral"] | null {
  if (!isObj(v) || str(v.source) !== "ADS") return null;
  const adId = str(v.ad_id);
  return adId ? { adId, ctwaClid: null } : null;
}

function seconds(v: unknown): Date {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? new Date(n * 1000) : new Date();
}
