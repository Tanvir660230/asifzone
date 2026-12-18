import { describe, expect, it, vi, afterEach } from "vitest";
import { LineWatcher, type Ring, type RingEnd, type SipSocket } from "./line-watcher";
import { buildRequest, contactUris, digestAuthorization, displayName, header, parseChallenge, parseSip, sipUser, type SipMessage } from "./sip-wire";

/** A fake IP Call BD: answers REGISTER with a digest challenge, then 200 with the bindings it keeps. */
class FakePbx {
  sent: SipMessage[] = [];
  bindings: string[];
  /** true: a new REGISTER replaces every other binding (a one-device line). */
  constructor(existing: string[], private readonly singleDevice = false) {
    this.bindings = [...existing];
  }
  private listeners: Record<string, Array<(arg?: unknown) => void>> = {};
  socket: SipSocket = {
    send: (data: string) => this.receive(parseSip(data)!),
    close: () => this.emit("close"),
    on: (event: string, listener: (arg?: unknown) => void) => {
      (this.listeners[event] ??= []).push(listener);
    },
  } as SipSocket;
  emit(event: string, arg?: unknown) {
    for (const l of this.listeners[event] ?? []) l(arg);
  }
  deliver(raw: string) {
    this.emit("message", raw);
  }
  private reply(req: SipMessage, status: string, extra: string[] = []) {
    const lines = [`SIP/2.0 ${status}`, `Via: ${header(req, "via")}`, `From: ${header(req, "from")}`, `To: ${header(req, "to")};tag=pbx`, `Call-ID: ${header(req, "call-id")}`, `CSeq: ${header(req, "cseq")}`, ...extra, "Content-Length: 0"];
    this.deliver(`${lines.join("\r\n")}\r\n\r\n`);
  }
  private receive(msg: SipMessage) {
    this.sent.push(msg);
    if (msg.kind !== "REQUEST" || msg.method !== "REGISTER") return;
    if (!header(msg, "authorization")) return this.reply(msg, "401 Unauthorized", ['WWW-Authenticate: Digest realm="ipcall", nonce="abc123", qop="auth"']);
    const contact = /<([^>]+)>/.exec(header(msg, "contact"))?.[1];
    const expires = header(msg, "expires");
    if (contact && expires === "0") this.bindings = this.bindings.filter((b) => b !== contact);
    else if (contact) this.bindings = this.singleDevice ? [contact] : [...this.bindings.filter((b) => b !== contact), contact];
    this.reply(msg, "200 OK", this.bindings.map((b) => `Contact: <${b}>;expires=${b === contact ? 120 : 300}`));
  }
}

const config = { websocketUrl: "wss://talk.ipcall.bd/ws", domain: "talk.ipcall.bd", extension: "55500", password: "secret" };

function invite(callId: string, from = '"Rina" <sip:01711000000@talk.ipcall.bd>;tag=c1') {
  return buildRequest("INVITE", "sip:55500@x.invalid;transport=ws", [
    ["Via", "SIP/2.0/WSS 1.2.3.4;branch=z9hG4bKinv1"],
    ["From", from],
    ["To", "<sip:55500@talk.ipcall.bd>"],
    ["Call-ID", callId],
    ["CSeq", "1 INVITE"],
  ], "v=0\r\n");
}

function cancel(callId: string, reason?: string) {
  return buildRequest("CANCEL", "sip:55500@x.invalid;transport=ws", [
    ["Via", "SIP/2.0/WSS 1.2.3.4;branch=z9hG4bKinv1"],
    ["From", '"Rina" <sip:01711000000@talk.ipcall.bd>;tag=c1'],
    ["To", "<sip:55500@talk.ipcall.bd>"],
    ["Call-ID", callId],
    ["CSeq", "1 CANCEL"],
    ...(reason ? ([["Reason", reason]] as Array<[string, string]>) : []),
  ]);
}

function setup(existing: string[], singleDevice = false) {
  const pbx = new FakePbx(existing, singleDevice);
  const rings: Ring[] = [];
  const ends: Array<[Ring, RingEnd]> = [];
  const watcher = new LineWatcher(config, { onRing: (r) => rings.push(r), onRingEnd: (r, how) => ends.push([r, how]) }, () => pbx.socket);
  watcher.start();
  pbx.emit("open");
  return { pbx, watcher, rings, ends };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("sip-wire", () => {
  it("parses a request with compact headers and reads the caller", () => {
    const msg = parseSip("INVITE sip:1@x SIP/2.0\r\nf: \"Rafi Ahmed\" <sip:8801711000000@talk.ipcall.bd>;tag=1\r\ni: abc\r\n\r\n")!;
    expect(msg.method).toBe("INVITE");
    expect(sipUser(header(msg, "from"))).toBe("8801711000000");
    expect(displayName(header(msg, "from"))).toBe("Rafi Ahmed");
    expect(header(msg, "call-id")).toBe("abc");
  });

  it("lists every binding a REGISTER 200 carries, comma-joined or not", () => {
    const msg = parseSip("SIP/2.0 200 OK\r\nContact: <sip:1@a.invalid;transport=ws>;expires=300, <sip:1@b.invalid;transport=ws>;expires=200\r\nm: <sip:1@c.invalid>\r\n\r\n")!;
    expect(contactUris(msg)).toEqual(["sip:1@a.invalid;transport=ws", "sip:1@b.invalid;transport=ws", "sip:1@c.invalid"]);
  });

  it("answers a digest challenge as RFC 2617 computes it", () => {
    // RFC 2617 §3.5's worked example.
    const challenge = parseChallenge('Digest realm="testrealm@host.com", qop="auth,auth-int", nonce="dcd98b7102dd2f0e8b11d0f600bfb0c093", opaque="5ccc069c403ebaf9f0171e9517f40e41"');
    const value = digestAuthorization({ challenge, method: "GET", uri: "/dir/index.html", username: "Mufasa", password: "Circle Of Life", cnonce: "0a4f113b", nc: 1 });
    expect(value).toContain('response="6629fae49393a05397450978507c4ef1"');
    expect(value).toContain('opaque="5ccc069c403ebaf9f0171e9517f40e41"');
  });
});

describe("LineWatcher", () => {
  it("registers with the password, keeps the browsers on the line, and rings until the caller hangs up", () => {
    const { pbx, watcher, rings, ends } = setup(["sip:55500@browser1.invalid;transport=ws"]);
    expect(watcher.state).toBe("watching");
    expect(pbx.bindings).toHaveLength(2);
    const auth = pbx.sent.find((m) => header(m, "authorization"));
    expect(auth && header(auth, "authorization")).toMatch(/username="55500".*realm="ipcall"/);

    pbx.sent = [];
    pbx.deliver(invite("ring-1"));
    expect(pbx.sent.map((m) => m.status)).toEqual([100, 180]);
    expect(header(pbx.sent[1]!, "to")).toMatch(/;tag=/);
    expect(rings).toEqual([expect.objectContaining({ id: "ring-1", from: "01711000000", name: "Rina" })]);

    pbx.sent = [];
    pbx.deliver(cancel("ring-1"));
    expect(pbx.sent.map((m) => `${m.status} ${header(m, "cseq")}`)).toEqual(["200 1 CANCEL", "487 1 INVITE"]);
    expect(ends.map(([r, how]) => [r.id, how])).toEqual([["ring-1", "hung-up"]]);
  });

  it("tells a ring picked up on another phone from one the caller gave up on", () => {
    const { pbx, ends } = setup([]);
    pbx.deliver(invite("ring-2"));
    pbx.deliver(cancel("ring-2", 'SIP;cause=200;text="Call completed elsewhere"'));
    expect(ends[0]![1]).toBe("answered-elsewhere");
  });

  it("never answers: no 200 to an INVITE, ever", () => {
    vi.useFakeTimers();
    const { pbx, ends } = setup([]);
    pbx.sent = [];
    pbx.deliver(invite("ring-3"));
    vi.advanceTimersByTime(200_000);
    expect(pbx.sent.filter((m) => cseqOfInvite(m)).map((m) => m.status)).toEqual([100, 180, 480]);
    expect(ends[0]![1]).toBe("timeout");
  });

  it("steps off a line that keeps one device, so the staff browsers stay on it", () => {
    const { pbx, watcher } = setup(["sip:55500@browser1.invalid;transport=ws"], true);
    expect(watcher.state).toBe("single-device");
    const last = pbx.sent.filter((m) => m.method === "REGISTER").at(-1)!;
    expect(header(last, "expires")).toBe("0");
  });

  it("refreshes before the registrar's own expiry", () => {
    vi.useFakeTimers();
    const { pbx } = setup([]);
    const before = pbx.sent.filter((m) => m.method === "REGISTER").length;
    // The fake grants 120 s on our contact: the refresh goes out at 80% of that.
    vi.advanceTimersByTime(97_000);
    expect(pbx.sent.filter((m) => m.method === "REGISTER").length).toBeGreaterThan(before);
  });

  it("checks again on every refresh, so browsers that join a one-device line later are protected too", () => {
    vi.useFakeTimers();
    // Nobody online when the server joins (a night-time restart): nothing to protect yet.
    const { pbx, watcher } = setup([], true);
    expect(watcher.state).toBe("watching");
    // Morning: a staff browser registers and the one-device line drops the server's binding.
    pbx.bindings = ["sip:55500@browser1.invalid;transport=ws"];
    vi.advanceTimersByTime(97_000);
    expect(watcher.state).toBe("single-device");
    const last = pbx.sent.filter((m) => m.method === "REGISTER").at(-1)!;
    expect(header(last, "expires")).toBe("0");
  });

  it("lets a ring go when staff decline it in the browser", () => {
    const { pbx, watcher, ends } = setup([]);
    pbx.deliver(invite("ring-4"));
    pbx.sent = [];
    expect(watcher.release("ring-4")).toBe(true);
    expect(pbx.sent.map((m) => m.status)).toEqual([480]);
    expect(ends.map(([r, how]) => [r.id, how])).toEqual([["ring-4", "released"]]);
    expect(watcher.release("ring-4")).toBe(false);
  });

  it("answers the line's keep-alive OPTIONS", () => {
    const { pbx } = setup([]);
    pbx.sent = [];
    pbx.deliver(buildRequest("OPTIONS", "sip:55500@x.invalid", [["Via", "SIP/2.0/WSS 1.2.3.4;branch=z9hG4bKo"], ["From", "<sip:pbx@talk.ipcall.bd>;tag=p"], ["To", "<sip:55500@talk.ipcall.bd>"], ["Call-ID", "opt"], ["CSeq", "5 OPTIONS"]]));
    expect(pbx.sent.map((m) => m.status)).toEqual([200]);
  });
});

function cseqOfInvite(m: SipMessage) {
  return m.kind === "RESPONSE" && /INVITE$/.test(header(m, "cseq"));
}
