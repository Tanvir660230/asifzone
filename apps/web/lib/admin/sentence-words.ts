import { fill } from "@/lib/ui-words";

/** Sentences the server and the shared package put together with names inside, in the reader's language (docs/ADMIN_LANGUAGE.md):
 * the fixed words go through `t`, a name (a product, a person, a channel, a courier) stays as it is. With a `t` that changes
 * nothing, the sentence comes back exactly as it was. */
type Words = (phrase: string) => string;

const capital = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);

/** Each part between " · " and " — " on its own; a part that isn't in the list (a name) stays. */
const pieces = (t: Words, text: string) => text.split(/( · | — )/).map((p) => (p === " · " || p === " — " ? p : t(p))).join("");

/** "Facebook", "Facebook ads", "Other websites": where a visit came from (apps/api traffic.service.ts). */
export function channelName(t: Words, label: string): string {
  const ads = /^(.+) ads$/.exec(label);
  return ads ? t("{channel} ads").replace("{channel}", () => t(ads[1]!)) : t(label);
}

/** "Orders", "Visits from Facebook": what was unusual. */
export function anomalyName(t: Words, label: string): string {
  const from = /^Visits from (.+)$/.exec(label);
  return from ? t("Visits from {channel}").replace("{channel}", () => channelName(t, from[1]!)) : t(label);
}

/** One line of the daily brief (apps/api daily-brief.ts). */
export function briefLine(t: Words, line: string): string {
  const unusual = /^(.+) were (up|down): (.+)$/.exec(line);
  if (unusual) {
    const say = unusual[2] === "up" ? t("{what} were up: {figures}") : t("{what} were down: {figures}");
    return say.replace("{what}", () => anomalyName(t, unusual[1]!)).replace("{figures}", () => t(unusual[3]!));
  }
  const runOut = /^(\d+ items? runs? out within \d+ days?): (.+?)( and \d+ more)? — (reorder in .+)$/.exec(line);
  if (runOut) {
    const names = runOut[2]!.replace(/\((today|\d+ days?)\)/g, (_, when: string) => `(${t(when)})`);
    return `${t(runOut[1]!)}: ${names}${runOut[3] ? t(runOut[3]) : ""} — ${t(runOut[4]!)}`;
  }
  const headed = /^((?:Sun|Mon|Tues|Wednes|Thurs|Fri|Satur)day|Best channel|Calls|Confirmed by phone): (.+)$/.exec(line);
  if (headed) return `${t(headed[1]!)}: ${pieces(t, headed[2]!)}`;
  return pieces(t, line);
}

/** Why an order or a phone number is worth a look (packages/shared courier-trust.ts, apps/api order-risk.ts). */
export function courierReason(t: Words, reason: string): string {
  const others = /^(Other couriers: .+ delivered) \((.+)\)$/.exec(reason);
  if (!others) return t(reason);
  const each = others[2]!.replace(/\d+ of \d+/g, (count) => t(count));
  return `${t(others[1]!)} (${each})`;
}

/** A product to-do's title (apps/api product-actions.ts): the size and colour in it stay. */
export function productActionTitle(t: Words, title: string): string {
  const gone = /^(.+) is sold out$/.exec(title);
  if (gone) return t("{item} is sold out").replace("{item}", () => gone[1]!);
  const restock = /^Restock (.+) — (about \d+ days? left)$/.exec(title);
  if (restock) return `${t("Restock {item}").replace("{item}", () => restock[1]!)} — ${t(restock[2]!)}`;
  return t(title);
}

/** Why an order wasn't reported to an ad platform (apps/api delivered.ts, messaging-purchase.ts). A platform's own error stays. */
export function adSignalReason(t: Words, reason: string): string {
  const now = /^order is (.+) now$/.exec(reason);
  if (now) return t("order is {status} now").replace("{status}", () => t(capital(now[1]!)));
  const chat = /^(.+) chats cannot be reported to Meta$/.exec(reason);
  if (chat) return t("{channel} chats cannot be reported to Meta").replace("{channel}", () => chat[1]!);
  return t(reason);
}

/** What a status change does, or why it isn't allowed (packages/shared order-state.ts): the message and the statuses named in it. */
export function orderMoveText(t: Words, text: string): string {
  if (t("Pending") === "Pending") return text;
  const sms = /^The customer gets the "(order \w+)" SMS \(if enabled in SMS settings\)\.$/.exec(text);
  if (sms) return fill(t('The customer gets the "{event}" SMS (if it is on in SMS settings).'), { event: t(capital(sms[1]!)) });
  const closed = /^A (.+) order can't be moved to (.+?)( \(only to refunded, once a refund is recorded\))? — place a new order instead$/.exec(text);
  if (closed) {
    const say = closed[3] ? t("The order is {from}, so it can't become {to} (only Refunded, once a refund is recorded). Place a new order instead.") : t("The order is {from}, so it can't become {to}. Place a new order instead.");
    return fill(say, { from: t(capital(closed[1]!)), to: t(capital(closed[2]!)) });
  }
  const move = /^An order can't move from (.+) to (.+)$/.exec(text);
  return move ? fill(t("The order can't go from {from} to {to}"), { from: t(capital(move[1]!)), to: t(capital(move[2]!)) }) : t(text);
}

/** What the homepage editor says is wrong with a section: the message alone, or with the field before it ("heading: Required"). */
export function studioCheckText(t: Words, message: string): string {
  const whole = t(message);
  const field = whole === message ? /^([a-z][a-z ]*(?:#\d+[a-z ]*)?): (.+)$/.exec(message) : null;
  if (!field) return whole;
  const name = capital(field[1]!);
  return `${t(name) === name ? field[1] : t(name)}: ${t(field[2]!)}`;
}

/** A line of a customer's history (apps/api customer.service.ts): the order number and the campaign's name stay. */
export function timelineLabel(t: Words, label: string): string {
  const order = /^Order (.+) placed$/.exec(label);
  if (order) return fill(t("Order {order} placed"), { order: order[1]! });
  const sms = /^SMS sent — (.+)$/.exec(label);
  return sms ? `${t("SMS sent")} — ${sms[1]}` : t(label);
}
