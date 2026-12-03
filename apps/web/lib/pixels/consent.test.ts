import { afterEach, describe, expect, it, vi } from "vitest";

// The store's consent rule (Settings › Integrations › Tracking consent) decides only what an undecided shopper gets;
// an explicit Allow or Decline always wins.

let mode = "";
vi.mock("../runtime-config", () => ({ publicRuntimeConfig: () => ({ trackingConsent: mode }) }));

function browser(stored: string | null) {
  const data = new Map<string, string>(stored ? [["az_tracking_consent_v1", stored]] : []);
  vi.stubGlobal("window", {
    localStorage: { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) },
  });
}

async function consent() {
  vi.resetModules();
  return import("./consent");
}

afterEach(() => vi.unstubAllGlobals());

describe("tracking consent", () => {
  it("ask (the default): nothing runs until the shopper allows", async () => {
    for (const m of ["", "ask", "anything-else"]) {
      mode = m;
      browser(null);
      const c = await consent();
      expect(c.trackingConsentMode()).toBe("ask");
      expect(c.hasAdTrackingConsent()).toBe(false);
    }
    browser("granted");
    expect((await consent()).hasAdTrackingConsent()).toBe(true);
  });

  it("notice: runs for an undecided shopper, and Decline stops it", async () => {
    mode = "notice";
    browser(null);
    expect((await consent()).hasAdTrackingConsent()).toBe(true);
    browser("denied");
    expect((await consent()).hasAdTrackingConsent()).toBe(false);
    browser("granted");
    expect((await consent()).hasAdTrackingConsent()).toBe(true);
  });

  it("never reports consent on the server", async () => {
    mode = "notice";
    vi.stubGlobal("window", undefined);
    expect((await consent()).hasAdTrackingConsent()).toBe(false);
  });
});

describe("the consent cookie the server reads", () => {
  function withCookies(stored: string | null) {
    browser(stored);
    const writes: string[] = [];
    let jar = "";
    (window as unknown as { location: { protocol: string } }).location = { protocol: "https:" };
    vi.stubGlobal("document", {
      get cookie() {
        return jar;
      },
      set cookie(value: string) {
        writes.push(value);
        jar = value.split(";")[0]!;
      },
    });
    return writes;
  }

  it("mirrors what the pixels obey right now, and writes only when it changes", async () => {
    mode = "notice";
    const writes = withCookies(null);
    const c = await consent();
    c.syncAdConsentCookie();
    c.syncAdConsentCookie();
    expect(writes).toEqual(["az_ad_consent=granted; Max-Age=31536000; Path=/; SameSite=Lax; Secure"]);
  });

  it("follows the shopper's choice the moment they make it", async () => {
    mode = "ask";
    const writes = withCookies(null);
    vi.stubGlobal("CustomEvent", class {});
    (window as unknown as { dispatchEvent: () => void }).dispatchEvent = () => {};
    const c = await consent();
    c.syncAdConsentCookie();
    c.setAdTrackingConsent("granted");
    expect(writes.map((w) => w.split(";")[0])).toEqual(["az_ad_consent=denied", "az_ad_consent=granted"]);
  });
});
