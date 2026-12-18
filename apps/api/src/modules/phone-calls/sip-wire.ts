import { createHash, randomBytes } from "node:crypto";

/**
 * Just enough SIP (RFC 3261) over WebSocket (RFC 7118) for the server to sit on the store's IP Call BD line and hear it
 * ring: REGISTER with digest auth, and the replies to an INVITE that keep it ringing (never an answer). Pure — the
 * connection is line-watcher.ts.
 */

export interface SipMessage {
  /** "REQUEST" with method/uri, or "RESPONSE" with status. */
  kind: "REQUEST" | "RESPONSE";
  method: string;
  uri: string;
  status: number;
  reason: string;
  /** Header lines in order, names as sent. */
  headers: Array<[string, string]>;
  body: string;
}

const COMPACT: Record<string, string> = { v: "via", f: "from", t: "to", i: "call-id", m: "contact", l: "content-length", k: "supported", c: "content-type" };

const canonical = (name: string) => {
  const lower = name.trim().toLowerCase();
  return COMPACT[lower] ?? lower;
};

export function parseSip(raw: string): SipMessage | null {
  const split = raw.indexOf("\r\n\r\n");
  const head = split >= 0 ? raw.slice(0, split) : raw;
  const body = split >= 0 ? raw.slice(split + 4) : "";
  const lines = head.split("\r\n");
  const first = lines.shift() ?? "";
  const headers: Array<[string, string]> = [];
  for (const line of lines) {
    // A folded line continues the header above it.
    if (/^[ \t]/.test(line) && headers.length) {
      headers[headers.length - 1]![1] += ` ${line.trim()}`;
      continue;
    }
    const colon = line.indexOf(":");
    if (colon > 0) headers.push([line.slice(0, colon).trim(), line.slice(colon + 1).trim()]);
  }
  const response = /^SIP\/2\.0\s+(\d{3})\s*(.*)$/.exec(first);
  if (response) return { kind: "RESPONSE", method: "", uri: "", status: Number(response[1]), reason: response[2] ?? "", headers, body };
  const request = /^([A-Z]+)\s+(\S+)\s+SIP\/2\.0$/.exec(first);
  if (request) return { kind: "REQUEST", method: request[1]!, uri: request[2]!, status: 0, reason: "", headers, body };
  return null;
}

/** Every value of a header (compact forms included), in order. */
export function headerAll(msg: SipMessage, name: string): string[] {
  const want = canonical(name);
  return msg.headers.filter(([n]) => canonical(n) === want).map(([, v]) => v);
}

export function header(msg: SipMessage, name: string): string {
  return headerAll(msg, name)[0] ?? "";
}

/** CSeq "12 INVITE" → { seq: 12, method: "INVITE" }. */
export function cseqOf(msg: SipMessage): { seq: number; method: string } {
  const [seq, method] = header(msg, "cseq").split(/\s+/);
  return { seq: Number(seq) || 0, method: (method ?? "").toUpperCase() };
}

/** The user part of a From/To/Contact value: `"Rafi" <sip:01711000000@x>;tag=1` → "01711000000". */
export function sipUser(value: string): string {
  const m = /sips?:([^@;>\s]+)@/i.exec(value);
  return m ? decodeURIComponent(m[1]!) : "";
}

/** The display name of a From value, if any. */
export function displayName(value: string): string {
  const quoted = /^\s*"([^"]*)"/.exec(value);
  if (quoted) return quoted[1]!.trim();
  const bare = /^\s*([^<"]+?)\s*</.exec(value);
  return bare ? bare[1]!.trim() : "";
}

/** The Contact URIs a REGISTER 200 lists (its current bindings). */
export function contactUris(msg: SipMessage): string[] {
  return headerAll(msg, "contact")
    .flatMap((v) => v.split(/,(?=\s*(?:"[^"]*"\s*)?<)/))
    .map((v) => /<([^>]+)>/.exec(v)?.[1] ?? v.split(";")[0]!.trim())
    .filter(Boolean);
}

export function randomToken(bytes = 8): string {
  return randomBytes(bytes).toString("hex");
}

/** A digest challenge (WWW-Authenticate / Proxy-Authenticate): `Digest realm="x", nonce="y", qop="auth"`. */
export function parseChallenge(value: string): Record<string, string> {
  const out: Record<string, string> = {};
  const body = value.replace(/^\s*Digest\s+/i, "");
  const re = /([a-zA-Z0-9_-]+)\s*=\s*(?:"([^"]*)"|([^,\s]+))/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) out[m[1]!.toLowerCase()] = m[2] ?? m[3] ?? "";
  return out;
}

const md5 = (s: string) => createHash("md5").update(s).digest("hex");

/** The Authorization value answering a digest challenge (MD5, with qop=auth when offered). */
export function digestAuthorization(input: {
  challenge: Record<string, string>;
  method: string;
  uri: string;
  username: string;
  password: string;
  cnonce?: string;
  nc?: number;
}): string {
  const { challenge, method, uri, username, password } = input;
  const realm = challenge.realm ?? "";
  const nonce = challenge.nonce ?? "";
  const ha1 = md5(`${username}:${realm}:${password}`);
  const ha2 = md5(`${method}:${uri}`);
  const qop = (challenge.qop ?? "").split(",").map((q) => q.trim()).includes("auth") ? "auth" : "";
  const parts = [`Digest username="${username}"`, `realm="${realm}"`, `nonce="${nonce}"`, `uri="${uri}"`];
  if (qop) {
    const nc = (input.nc ?? 1).toString(16).padStart(8, "0");
    const cnonce = input.cnonce ?? randomToken(8);
    parts.push(`response="${md5(`${ha1}:${nonce}:${nc}:${cnonce}:${qop}:${ha2}`)}"`, `qop=${qop}`, `nc=${nc}`, `cnonce="${cnonce}"`);
  } else {
    parts.push(`response="${md5(`${ha1}:${nonce}:${ha2}`)}"`);
  }
  parts.push("algorithm=MD5");
  if (challenge.opaque) parts.push(`opaque="${challenge.opaque}"`);
  return parts.join(", ");
}

export function buildRequest(method: string, uri: string, headers: Array<[string, string]>, body = ""): string {
  const lines = [`${method} ${uri} SIP/2.0`, ...headers.map(([n, v]) => `${n}: ${v}`), `Content-Length: ${Buffer.byteLength(body)}`];
  return `${lines.join("\r\n")}\r\n\r\n${body}`;
}

/** A response to `request`: its Via, From, Call-ID and CSeq copied, its To with `toTag` added when it has none. */
export function buildResponse(request: SipMessage, status: number, reason: string, options: { toTag?: string; extra?: Array<[string, string]> } = {}): string {
  const lines = [`SIP/2.0 ${status} ${reason}`];
  for (const via of headerAll(request, "via")) lines.push(`Via: ${via}`);
  lines.push(`From: ${header(request, "from")}`);
  const to = header(request, "to");
  lines.push(`To: ${options.toTag && !/;\s*tag=/i.test(to) ? `${to};tag=${options.toTag}` : to}`);
  lines.push(`Call-ID: ${header(request, "call-id")}`);
  lines.push(`CSeq: ${header(request, "cseq")}`);
  for (const [n, v] of options.extra ?? []) lines.push(`${n}: ${v}`);
  lines.push("Content-Length: 0");
  return `${lines.join("\r\n")}\r\n\r\n`;
}

/** Hung up because another phone on the line picked up ("Call completed elsewhere", Reason cause=200). */
export function answeredElsewhere(cancel: SipMessage): boolean {
  return /cause\s*=\s*200|completed elsewhere/i.test(header(cancel, "reason"));
}
