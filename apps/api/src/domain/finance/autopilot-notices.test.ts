import { describe, it, expect } from "vitest";
import { autopilotNotices } from "./autopilot-notices";

const ok = { ok: true };
const run = (over: Record<string, unknown> = {}) => ({ payouts: ok, ownerDrawings: ok, adSpend: ok, depreciation: ok, profitShares: ok, ...over }) as never;

describe("what the money autopilot puts on the bell", () => {
  it("nothing when every step worked, or was skipped", () => {
    expect(autopilotNotices(run())).toEqual([]);
    expect(autopilotNotices(run({ adSpend: { ok: true, skipped: "META_NOT_CONNECTED" } }))).toEqual([]);
  });

  it("a dead ad token: one notice a day, with the reason and where to fix it", () => {
    const [n, ...rest] = autopilotNotices(run({ adSpend: { ok: false, error: "act_1: Error validating access token: Session has expired" } }));
    expect(rest).toEqual([]);
    expect(n).toMatchObject({ type: "finance.autopilot_ads", title: "Ad spend did not sync", link: "/admin/settings/integrations", repeatAfterH: 24 });
    expect(n!.body).toContain("Session has expired");
    expect(n!.body).toContain("Settings › Integrations");
  });

  it("a payout with parcels that match no order: one notice per payout, named, once a week", () => {
    const out = autopilotNotices(run({ payouts: { ok: true, waiting: [{ reference: "steadfast:SFC-33998530", parcels: 2 }, { reference: "steadfast:SFC-1", parcels: 1 }] } }));
    expect(out.map((n) => n.title)).toEqual(["Payout SFC-33998530 is waiting for you", "Payout SFC-1 is waiting for you"]);
    expect(out[0]).toMatchObject({ type: "finance.payout_waiting", repeatAfterH: 168 });
    expect(out[0]!.body).toMatch(/^2 parcels in it match no order/);
    expect(out[1]!.body).toMatch(/^1 parcel in it matches no order/);
  });

  it("a very long provider error is cut short", () => {
    const [n] = autopilotNotices(run({ payouts: { ok: false, error: "x".repeat(900) } }));
    expect(n!.type).toBe("finance.autopilot_payouts");
    expect(n!.body.length).toBeLessThan(360);
  });
});
