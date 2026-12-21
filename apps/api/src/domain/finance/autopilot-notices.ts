import { prisma } from "../../config/prisma";
import { captureError } from "../../lib/observability/error-capture";

/**
 * The money autopilot tells someone when it could not do its work (2026-12-21). A dead ad token once went three weeks
 * unseen because a failed step was only kept on the Finance centre page: now each failing step, and each payout that
 * waits for a person, puts one entry on the bell. Quiet when all is well; one reminder a day per failing step, one per
 * waiting payout a week.
 */

type Step = { ok: boolean; skipped?: string; error?: string; [k: string]: unknown };
type Run = { payouts: Step; ownerDrawings: Step; adSpend: Step; depreciation: Step; profitShares: Step };

export type AutopilotNotice = { type: string; title: string; body: string; link: string; /** Hours before the same notice may be raised again. */ repeatAfterH: number };

const DAY = 24;
const short = (s: string | undefined) => {
  const t = (s ?? "").replace(/\s+/g, " ").trim();
  return t.length > 240 ? `${t.slice(0, 239)}…` : t;
};

const FAILED: Array<{ step: keyof Run; type: string; title: string; hint: string; link: string }> = [
  { step: "adSpend", type: "finance.autopilot_ads", title: "Ad spend did not sync", hint: "Until it does, profit is shown without ad cost. Check the ad token in Settings › Integrations.", link: "/admin/settings/integrations" },
  { step: "payouts", type: "finance.autopilot_payouts", title: "Courier payouts did not import", hint: "Check the courier connection in Settings › Integrations.", link: "/admin/finance/settlements" },
  { step: "ownerDrawings", type: "finance.autopilot_drawings", title: "Payouts taken by the owner were not recorded", hint: "Open the Finance centre to see what stopped it.", link: "/admin/finance/center" },
  { step: "depreciation", type: "finance.autopilot_depreciation", title: "Monthly depreciation did not run", hint: "Open the Finance centre to see what stopped it.", link: "/admin/finance/center" },
  { step: "profitShares", type: "finance.autopilot_shares", title: "Profit shares were not worked out", hint: "Open the Finance centre to see what stopped it.", link: "/admin/finance/center" },
];

/** What one run should put on the bell. Pure. */
export function autopilotNotices(run: Run): AutopilotNotice[] {
  const out: AutopilotNotice[] = [];
  for (const f of FAILED) {
    const s = run[f.step];
    if (s.ok) continue;
    out.push({ type: f.type, title: f.title, body: [short(s.error), f.hint].filter(Boolean).join(" — "), link: f.link, repeatAfterH: DAY });
  }
  const waiting = Array.isArray(run.payouts.waiting) ? (run.payouts.waiting as Array<{ reference?: unknown; parcels?: unknown }>) : [];
  for (const w of waiting) {
    const ref = String(w.reference ?? "").replace(/^steadfast:/, "");
    const n = Number(w.parcels) || 0;
    if (!ref) continue;
    out.push({
      type: "finance.payout_waiting",
      title: `Payout ${ref} is waiting for you`,
      body: `${n} parcel${n === 1 ? "" : "s"} in it match${n === 1 ? "es" : ""} no order here, so it was not posted. Open it to match them or count them as sales outside the website.`,
      link: "/admin/finance/settlements",
      repeatAfterH: 7 * DAY,
    });
  }
  return out;
}

/** Puts a run's notices on the bell, skipping any raised recently. Never throws: the run itself already succeeded. */
export async function raiseAutopilotNotices(run: Run, now = new Date()): Promise<number> {
  let raised = 0;
  try {
    for (const n of autopilotNotices(run)) {
      const since = new Date(now.getTime() - n.repeatAfterH * 3_600_000);
      const seen = await prisma.notification.findFirst({ where: { type: n.type, title: n.title, createdAt: { gte: since } }, select: { id: true } });
      if (seen) continue;
      await prisma.notification.create({ data: { type: n.type, title: n.title, body: n.body, link: n.link } });
      raised += 1;
    }
  } catch (err) {
    captureError(err, { msg: "[finance-autopilot] notices failed:" });
  }
  return raised;
}
