/** Sentences the server and the shared package put together with names inside, in the reader's language (docs/ADMIN_LANGUAGE.md):
 * the fixed words go through `t`, a name (a product, a person, a channel, a courier) stays as it is. With a `t` that changes
 * nothing, the sentence comes back exactly as it was. */
type Words = (phrase: string) => string;

/** Each part between " · " and " — " on its own; a part that isn't in the list (a name) stays. */
const pieces = (t: Words, text: string) => text.split(/( · | — )/).map((p) => (p === " · " || p === " — " ? p : t(p))).join("");

/** "Orders", "Visits from Facebook": what was unusual. */
export function anomalyName(t: Words, label: string): string {
  const from = /^Visits from (.+)$/.exec(label);
  return from ? t("Visits from {channel}").replace("{channel}", () => t(from[1]!)) : t(label);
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
