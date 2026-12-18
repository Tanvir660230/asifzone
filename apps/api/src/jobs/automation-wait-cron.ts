import { createObservedWorker } from "../lib/observability/jobs";
import { createQueue, queueConnection } from "../lib/queue";
import { sweepWaitingRules } from "../modules/automation/automation.service";

const QUEUE_NAME = "automation-wait";

/** Waiting rules (ERP OS W7): every 15 minutes, act on orders that have sat too long in one status — "not confirmed
 * after 4 hours → a task for the caller". Each wait acts once (automation.service.ts sweepWaitingRules). One job at a
 * time; a store with no waiting rule costs one small query. */
export async function startAutomationWaitCron() {
  const queue = createQueue(QUEUE_NAME);
  createObservedWorker(
    QUEUE_NAME,
    async () => {
      await sweepWaitingRules();
    },
    { connection: queueConnection, concurrency: 1 },
  );
  await queue.upsertJobScheduler("automation-wait-sweep", { pattern: "*/15 * * * *" }, { name: "sweep" });
}
