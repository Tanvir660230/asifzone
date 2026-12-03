import { afterEach, describe, expect, it, vi } from "vitest";
import { rememberGoogleClickIds } from "./click-ids";

function page(protocol = "https:") {
  const cookies: string[] = [];
  vi.stubGlobal("window", { location: { protocol } });
  vi.stubGlobal("document", {
    set cookie(value: string) {
      cookies.push(value);
    },
  });
  return cookies;
}

afterEach(() => vi.unstubAllGlobals());

describe("rememberGoogleClickIds", () => {
  it("keeps each Google click id from the landing URL for 90 days", () => {
    const cookies = page();
    rememberGoogleClickIds("?utm_source=google&gclid=Cj0KCQiA_abc-123&wbraid=1AAAAwbraid-9");
    expect(cookies).toEqual([
      "az_gclid=Cj0KCQiA_abc-123; Max-Age=7776000; Path=/; SameSite=Lax; Secure",
      "az_wbraid=1AAAAwbraid-9; Max-Age=7776000; Path=/; SameSite=Lax; Secure",
    ]);
  });

  it("writes nothing for a page without one, or for a value that is not a click id", () => {
    const cookies = page("http:");
    rememberGoogleClickIds("?fbclid=IwAR0abc");
    rememberGoogleClickIds("?gclid=%3Cscript%3E");
    expect(cookies).toEqual([]);
  });
});

describe("forgetGoogleClickIds", () => {
  it("expires the stored click ids when the shopper declines", async () => {
    const writes: string[] = [];
    vi.stubGlobal("document", {
      cookie: "az_gclid=Cj0KCQiA_abc-123; az_visitor=v1",
    });
    Object.defineProperty(document, "cookie", { get: () => "az_gclid=Cj0KCQiA_abc-123; az_visitor=v1", set: (v: string) => void writes.push(v) });
    const { forgetGoogleClickIds } = await import("./click-ids");
    forgetGoogleClickIds();
    expect(writes).toEqual(["az_gclid=; Max-Age=0; Path=/; SameSite=Lax"]);
  });
});
