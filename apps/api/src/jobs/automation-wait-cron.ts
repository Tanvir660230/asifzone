import { createObservedWorker } from "../lib/observability/jobs";
import { createQueue, queueConnection } from "../lib/queue";
import { captureError } from "../lib/observability/error-capture";
import { sweepWaitingRules } from "../modules/automation/automation.service";
import { sweepLeadRules, sweepStockRules } from "../modules/automation/automation-sweeps.service";

const QUEUE_NAME = "automation-wait";

/** Waiting rules (ERP OS W7): every 15 minutes, act on orders that have sat too long in one status — "not confirmed
 * after 4 hours → a task for the caller". Each wait acts once (automation.service.ts sweepWaitingRules). Then the
 * rules for products that ran low and people who left (automation-sweeps.service.ts). One job at a time; a store with none
 * of these rules costs three small queries. */
export async function startAutomationWaitCron() {
  const queue = createQueue(QUEUE_NAME);
  createObservedWorker(
    QUEUE_NAME,
    async () => {
      // One that fails doesn't hold up the others; the next run picks up what it missed.
      for (const sweep of [sweepWaitingRules, sweepStockRules, sweepLeadRules]) {
        try {
          await sweep();
        } catch (err) {
          captureError(err, { msg: "[automation] sweep failed", detail: sweep.name });
        }
      }
    },
    { connection: queueConnection, concurrency: 1 },
  );
  await queue.upsertJobScheduler("automation-wait-sweep", { pattern: "*/15 * * * *" }, { name: "sweep" });
}
