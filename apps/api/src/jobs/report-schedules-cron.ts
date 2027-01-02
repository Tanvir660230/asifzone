import { createObservedWorker } from "../lib/observability/jobs";
import { createQueue, queueConnection } from "../lib/queue";
import { storeContext } from "../domain/metrics/store-time";
import { sendScheduledReports } from "../modules/metrics/report-schedules.service";
import { DAILY_RETRY, DAILY_SCHEDULES, repeatFor } from "./daily-schedules";

const QUEUE_NAME = "report-schedules";

/** Saved reports people asked to get each morning, on Saturdays or on the 1st (docs/OWN_REPORTS.md). Each goes out once per
 * store day, so a failed run is simply retried. */
export async function startReportSchedulesCron() {
  const queue = createQueue(QUEUE_NAME);
  createObservedWorker(
    QUEUE_NAME,
    async () => {
      await sendScheduledReports();
    },
    { connection: queueConnection },
  );
  const { timezone } = await storeContext();
  await queue.upsertJobScheduler("report-schedules", repeatFor(DAILY_SCHEDULES.scheduledReports, timezone), { name: "reports", opts: DAILY_RETRY });
}
