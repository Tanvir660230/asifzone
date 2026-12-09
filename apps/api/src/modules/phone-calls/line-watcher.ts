import type { LineWatchState } from "@clothing-brand/shared";
import {
  answeredElsewhere,
  buildRequest,
  buildResponse,
  contactUris,
  cseqOf,
  digestAuthorization,
  displayName,
  header,
  parseChallenge,
  parseSip,
  randomToken,
  sipUser,
  type SipMessage,
} from "./sip-wire";

/**
 * The server's own seat on the store's IP Call BD line (2026-12-09). A phone or laptop only hears the line while the admin
 * is open on it — iOS and Android suspend a closed web app — so a customer ringing at night, or while every tab is shut,
 * reached nobody and left no trace. This registers the line like one more phone, never answers, and reports each ring:
 * the rings service (ring-alerts.service.ts) logs it and notifies staff phones, which open the admin to call back.
 *
 * Safety: a line that allows only one device would drop the staff browsers when this registers. The bindings are read
 * before and after every REGISTER (the first and each refresh, so browsers that join later are protected too); if the
 * browsers' bindings vanish, it unregisters at once and stays off ("single-device").
 */

export interface LineConfig {
  websocketUrl: string;
  domain: string;
  extension: string;
  password: string;
}

export interface Ring {
  /** The SIP Call-ID: one id per ring, the same on every phone it reaches. */
  id: string;
  /** The caller as the line sends it (usually 01XXXXXXXXX or 8801XXXXXXXXX). */
  from: string;
  name: string;
  startedAt: Date;
}

/** released: staff declined it in the browser, and this seat let it go (the line may still ring other phones). */
export type RingEnd = "answered-elsewhere" | "hung-up" | "timeout" | "released" | "lost";

export interface LineEvents {
  onRing: (ring: Ring) => void;
  onRingEnd: (ring: Ring, how: RingEnd) => void;
  onState?: (state: LineWatchState, detail: string | null) => void;
}

/** The slice of a WebSocket this uses (the `ws` package's client, or a fake in tests). */
export interface SipSocket {
  send(data: string): void;
  close(): void;
  ping?(): void;
  on(event: "open", listener: () => void): void;
  on(event: "message", listener: (data: unknown) => void): void;
  on(event: "close", listener: () => void): void;
  on(event: "error", listener: (err: Error) => void): void;
}

const EXPIRES_S = 300;
/** Ring as long as the line does, then give up (no line rings this long; it frees the entry if a CANCEL never comes). */
const RING_LIMIT_MS = 150_000;
const PING_EVERY_MS = 25_000;
const RETRY_MIN_MS = 5_000;
const RETRY_MAX_MS = 120_000;
/** Contacts this watcher registers carry this host prefix, so a check never mistakes an earlier run of it for a browser. */
export const WATCH_HOST_PREFIX = "azwatch-";

type Pending = { purpose: "query-before" | "register" | "query-after" | "unregister"; cseq: number; authTried: boolean; expires: number | null };

export class LineWatcher {
  state: LineWatchState = "off";
  detail: string | null = null;
  private socket: SipSocket | null = null;
  private stopped = false;
  private retryMs = RETRY_MIN_MS;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private refreshTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private readonly host = `${WATCH_HOST_PREFIX}${randomToken(6)}.invalid`;
  private readonly callId = `${randomToken(12)}@${this.host}`;
  private readonly fromTag = randomToken(6);
  private cseq = 0;
  private pending: Pending | null = null;
  private before: string[] | null = null;
  private readonly rings = new Map<string, { ring: Ring; invite: SipMessage; toTag: string; timer: ReturnType<typeof setTimeout> }>();

  constructor(
    private readonly config: LineConfig,
    private readonly events: LineEvents,
    private readonly connect: (url: string) => SipSocket,
  ) {}

  start(): void {
    this.stopped = false;
    this.open();
  }

  /** Unregisters (best effort) and closes; rings in progress end as "lost". */
  stop(): void {
    this.stopped = true;
    this.clearTimers();
    if (this.socket && this.state === "watching") this.sendRegister("unregister", 0);
    const socket = this.socket;
    this.socket = null;
    // Let the unregister leave before the socket closes.
    setTimeout(() => socket?.close(), 300);
    this.endAllRings("lost");
    this.setState("off", null);
  }

  private setState(state: LineWatchState, detail: string | null) {
    this.state = state;
    this.detail = detail;
    this.events.onState?.(state, detail);
  }

  private clearTimers() {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.refreshTimer) clearTimeout(this.refreshTimer);
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.retryTimer = this.refreshTimer = this.pingTimer = null;
  }

  private open() {
    if (this.stopped) return;
    this.setState("connecting", null);
    let socket: SipSocket;
    try {
      socket = this.connect(this.config.websocketUrl);
    } catch (err) {
      this.retry((err as Error).message);
      return;
    }
    this.socket = socket;
    socket.on("open", () => {
      if (this.socket !== socket) return;
      this.pingTimer = setInterval(() => socket.ping?.(), PING_EVERY_MS);
      this.registerChecked();
    });
    socket.on("message", (data) => {
      if (this.socket !== socket) return;
      const msg = parseSip(typeof data === "string" ? data : String(data));
      if (msg) this.handle(msg);
    });
    socket.on("error", () => {
      /* followed by close */
    });
    socket.on("close", () => {
      if (this.socket !== socket) return;
      this.socket = null;
      this.endAllRings("lost");
      this.retry("The connection to IP Call BD closed.");
    });
  }

  private retry(detail: string) {
    this.clearTimers();
    this.pending = null;
    if (this.stopped || this.state === "single-device") return;
    this.setState("failed", detail);
    this.retryTimer = setTimeout(() => this.open(), this.retryMs);
    this.retryMs = Math.min(RETRY_MAX_MS, this.retryMs * 2);
  }

  /** Who is on the line, then join, then who is on it now: the single-device check around every REGISTER. */
  private registerChecked() {
    this.sendRegister("query-before", null);
  }

  /** Staff declined this ring in the browser: stop ringing here (other phones on the line are not affected). */
  release(callId: string): boolean {
    const entry = this.rings.get(callId);
    if (!entry) return false;
    this.reply(entry.invite, 480, "Temporarily Unavailable", undefined, entry.toTag);
    this.end(callId, "released");
    return true;
  }

  private get aor() {
    return `sip:${this.config.extension}@${this.config.domain}`;
  }

  /** REGISTER: `expires` null = a bindings query (no Contact), 0 = unregister. */
  private sendRegister(purpose: Pending["purpose"], expires: number | null, authorization?: string) {
    if (!this.socket) return;
    this.cseq += 1;
    this.pending = { purpose, cseq: this.cseq, authTried: Boolean(authorization), expires };
    const registrar = `sip:${this.config.domain}`;
    const headers: Array<[string, string]> = [
      ["Via", `SIP/2.0/WSS ${this.host};branch=z9hG4bK${randomToken(8)}`],
      ["Max-Forwards", "70"],
      ["To", `<${this.aor}>`],
      ["From", `<${this.aor}>;tag=${this.fromTag}`],
      ["Call-ID", this.callId],
      ["CSeq", `${this.cseq} REGISTER`],
    ];
    if (expires !== null) {
      headers.push(["Contact", `<sip:${this.config.extension}@${this.host};transport=ws>;expires=${expires}`]);
      headers.push(["Expires", String(expires)]);
    }
    headers.push(["Allow", "INVITE,ACK,CANCEL,BYE,OPTIONS"], ["User-Agent", "StoreConsole-LineWatch/1"]);
    if (authorization) headers.push(["Authorization", authorization]);
    this.socket.send(buildRequest("REGISTER", registrar, headers));
  }

  private handle(msg: SipMessage) {
    if (msg.kind === "RESPONSE") return this.onResponse(msg);
    switch (msg.method) {
      case "INVITE":
        return this.onInvite(msg);
      case "CANCEL":
        return this.onCancel(msg);
      case "ACK":
        return;
      case "BYE":
        return this.reply(msg, 481, "Call/Transaction Does Not Exist");
      case "OPTIONS":
        return this.reply(msg, 200, "OK", [["Allow", "INVITE,ACK,CANCEL,BYE,OPTIONS"]]);
      case "NOTIFY":
      case "MESSAGE":
        return this.reply(msg, 200, "OK");
      default:
        return this.reply(msg, 501, "Not Implemented");
    }
  }

  private reply(request: SipMessage, status: number, reason: string, extra?: Array<[string, string]>, toTag?: string) {
    this.socket?.send(buildResponse(request, status, reason, { extra, toTag }));
  }

  private onResponse(msg: SipMessage) {
    const { seq, method } = cseqOf(msg);
    const pending = this.pending;
    if (method !== "REGISTER" || header(msg, "call-id") !== this.callId || !pending || seq !== pending.cseq) return;
    if (msg.status < 200) return;
    if ((msg.status === 401 || msg.status === 407) && !pending.authTried) {
      const challenge = parseChallenge(header(msg, msg.status === 401 ? "www-authenticate" : "proxy-authenticate"));
      const authorization = digestAuthorization({
        challenge,
        method: "REGISTER",
        uri: `sip:${this.config.domain}`,
        username: this.config.extension,
        password: this.config.password,
      });
      return this.sendRegister(pending.purpose, pending.expires, authorization);
    }
    this.pending = null;
    if (msg.status >= 300) {
      if (pending.purpose === "unregister") return;
      const detail =
        msg.status === 401 || msg.status === 403
          ? `IP Call BD refused the extension or password (${msg.status}).`
          : `IP Call BD refused the line (${msg.status} ${msg.reason}).`;
      // A bindings query some servers refuse: go straight to registering.
      if (pending.purpose === "query-before") {
        this.before = [];
        return this.sendRegister("register", EXPIRES_S);
      }
      if (pending.purpose === "query-after") return;
      this.socket?.close();
      return this.retry(detail);
    }
    switch (pending.purpose) {
      case "query-before":
        this.before = contactUris(msg).filter((uri) => !uri.includes(WATCH_HOST_PREFIX));
        return this.sendRegister("register", EXPIRES_S);
      case "register": {
        this.retryMs = RETRY_MIN_MS;
        this.setState("watching", null);
        // The registrar may grant less than asked: its value on our own Contact, else its Expires header.
        const ours = msg.headers.find(([n, v]) => /^(contact|m)$/i.test(n) && v.includes(this.host))?.[1] ?? "";
        const granted = Number(/expires=(\d+)/i.exec(ours)?.[1]) || Number(header(msg, "expires")) || EXPIRES_S;
        this.refreshTimer = setTimeout(() => this.registerChecked(), Math.max(30, granted * 0.8) * 1000);
        this.sendRegister("query-after", null);
        return;
      }
      case "query-after": {
        const now = contactUris(msg);
        const before = this.before ?? [];
        // Every browser that was on the line is gone now that this joined: the line keeps one device. Step off at once.
        if (before.length > 0 && !before.some((uri) => now.includes(uri))) {
          this.clearTimers();
          this.sendRegister("unregister", 0);
          this.setState("single-device", "This IP Call BD line keeps only one device at a time, so the server stays off it (it would push the staff browsers off).");
        }
        return;
      }
      case "unregister":
        return;
    }
  }

  private onInvite(invite: SipMessage) {
    const callId = header(invite, "call-id");
    // A re-INVITE (inside a dialog) never happens on a call this never answers.
    if (/;\s*tag=/i.test(header(invite, "to"))) return this.reply(invite, 481, "Call/Transaction Does Not Exist");
    if (this.rings.has(callId)) return;
    const from = header(invite, "from");
    const toTag = randomToken(6);
    this.reply(invite, 100, "Trying");
    // 180 opens an early dialog, which carries our Contact (RFC 3261 §12.1.1).
    this.reply(invite, 180, "Ringing", [["Contact", `<sip:${this.config.extension}@${this.host};transport=ws>`]], toTag);
    const ring: Ring = { id: callId, from: sipUser(from), name: displayName(from), startedAt: new Date() };
    const timer = setTimeout(() => {
      // Nobody hung up and the line never gave up: stop ringing here (other phones keep ringing).
      this.reply(invite, 480, "Temporarily Unavailable", undefined, toTag);
      this.end(callId, "timeout");
    }, RING_LIMIT_MS);
    this.rings.set(callId, { ring, invite, toTag, timer });
    this.events.onRing(ring);
  }

  private onCancel(cancel: SipMessage) {
    const callId = header(cancel, "call-id");
    this.reply(cancel, 200, "OK");
    const entry = this.rings.get(callId);
    if (!entry) return;
    this.reply(entry.invite, 487, "Request Terminated", undefined, entry.toTag);
    this.end(callId, answeredElsewhere(cancel) ? "answered-elsewhere" : "hung-up");
  }

  private end(callId: string, how: RingEnd) {
    const entry = this.rings.get(callId);
    if (!entry) return;
    clearTimeout(entry.timer);
    this.rings.delete(callId);
    this.events.onRingEnd(entry.ring, how);
  }

  private endAllRings(how: RingEnd) {
    for (const id of [...this.rings.keys()]) this.end(id, how);
  }
}
