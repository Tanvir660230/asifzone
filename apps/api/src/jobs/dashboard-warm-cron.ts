import { createObservedWorker } from "../lib/observability/jobs";
import { createQueue, queueConnection } from "../lib/queue";
import { warmBiCaches } from "../modules/bi/bi.service";
import { DASHBOARD_VISIT_KEY, warmSalesDashboardCaches } from "../modules/analytics/sales-analytics.service";
import { cacheGet } from "../config/redis";

const QUEUE_NAME = "dashboard-warm";

/** Owner, 2026-12-18: the admin Home took 10–12 s after a quiet spell — every heavy report had gone cold and all of them
 * computed at once on the one-CPU live server (customers' checkout slowed with it). Every five minutes this recomputes
 * the Home's heaviest reports one after the other, so a visit is served from a copy at most a few minutes old
 * (config/redis.ts cacheSwrRefresh). One job at a time; it only runs while the dashboard was opened in the last twelve
 * hours, so a quiet server isn't kept busy for nobody. */
export async function startDashboardWarmCron() {
  const queue = createQueue(QUEUE_NAME);
  createObservedWorker(
    QUEUE_NAME,
    async () => {
      if ((await cacheGet<number>(DASHBOARD_VISIT_KEY)) === null) return;
      await warmSalesDashboardCaches();
      await warmBiCaches();
    },
    { connection: queueConnection, concurrency: 1 },
  );
  await queue.upsertJobScheduler("dashboard-warm", { every: 5 * 60_000 }, { name: "warm" });
}
