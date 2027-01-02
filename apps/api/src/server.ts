import { app } from "./app";
import { env } from "./config/env";
import { prisma } from "./config/prisma";
import { verifyDatabaseRole } from "./config/database-guard";
import { redis } from "./config/redis";
import { startFlashSaleCron } from "./jobs/flash-sale-cron";
import { startCampaignSendWorker } from "./jobs/campaign-send-worker";
import { startCampaignSchedulerCron } from "./jobs/campaign-scheduler-cron";
import { startCourierStatusCron } from "./jobs/courier-status-cron";
import { startPaymentReconciliationCron } from "./jobs/payment-reconciliation-cron";
import { startStorageTrashCron } from "./jobs/storage-trash-cron";
import { startSiteHealthRetentionCron } from "./jobs/site-health-retention-cron";
import { startCheckoutLeadSweepCron } from "./jobs/checkout-lead-sweep-cron";
import { startDashboardWarmCron } from "./jobs/dashboard-warm-cron";
import { startAutomationWaitCron } from "./jobs/automation-wait-cron";
import { startMetaCapiWorker } from "./jobs/meta-capi-worker";
import { startOutboxWorker } from "./jobs/outbox-worker";
import { warmCustomerFacts } from "./modules/customers/customer-facts.service";
import { startFinanceReconciliationCron } from "./jobs/finance-reconciliation-cron";
import { startFinanceCommerceSyncCron } from "./jobs/finance-commerce-sync-cron";
import { startFinanceAutopilotCron } from "./jobs/finance-autopilot-cron";
import { startDailyBriefCron } from "./jobs/daily-brief-cron";
import { startPeriodReportCron } from "./jobs/period-report-cron";
import { startReportSchedulesCron } from "./jobs/report-schedules-cron";
import { startReviewRequestCron } from "./jobs/review-request-cron";
import { startCourierAutomationCron } from "./jobs/courier-automation-cron";
import { backfillBridgeSignals } from "./modules/courier/courier-bridge.service";
import { syncFlashSaleActivation } from "./modules/flash-sales/flash-sale.service";
import { installNetworkGuard, liveProvidersEnabled } from "./lib/provider-guard";
import { logger } from "./lib/observability/logger";
import { captureError, registerErrorReporter } from "./lib/observability/error-capture";
import { createErrorStoreReporter } from "./lib/observability/error-store-reporter";
import { validateProviderConfig } from "./providers/registry";
import { loadIntegrationOverrides, startIntegrationRefresh } from "./modules/settings/integrations.service";
import { startLineWatch, stopLineWatch } from "./modules/phone-calls/line-watch.runner";
import { startPbxSync, stopPbxSync } from "./modules/phone-calls/pbx-sync.runner";
import { startCallbackOverdue, stopCallbackOverdue } from "./modules/phone-calls/callback-overdue";
import { startAutoConfirmCalls, stopAutoConfirmCalls } from "./modules/phone-calls/auto-confirm-call.runner";
import { startAutoPickup, stopAutoPickup } from "./modules/courier/auto-pickup.service";
import { startLineBalanceWatch, stopLineBalanceWatch } from "./modules/phone-calls/line-balance";

let shuttingDown = false;

// Site health: production failures are grouped into ErrorGroup rows for Admin › System health. Registered once the
// database is reachable; until then captureError still logs.
const errorStore = createErrorStoreReporter();

async function main() {
  await prisma.$connect();
  registerErrorReporter(errorStore.report);
  // Demo mirror guard (docs/DEMO_DATA.md §5): refuses a half-built or mislabeled demo database.
  const database = await verifyDatabaseRole(prisma, env.nodeEnv);
  if (database.role === "demo") {
    logger.info(`[database] DEMO database ${database.database} (independent copy imported ${database.importedAt ?? "?"}) — production is never touched`);
  }
  // Credentials saved in Settings › Integrations override the environment — loaded before the provider check below, which
  // must see them (an explicitly selected provider may have its credentials only in the dashboard).
  await loadIntegrationOverrides();
  startIntegrationRefresh();

  // Phase 12 W5: refuse to start on an invalid provider selection (unknown name, or an explicitly selected provider
  // without its credentials in production). The error names variables only. Failing here keeps /health/ready red, so
  // docker/deploy.sh stops before the proxy switch.
  const providers = validateProviderConfig();
  logger.info("[providers] selection", {
    sms: providers.sms,
    email: providers.email,
    courier: providers.courier,
    push: providers.push,
    paymentGateways: providers.paymentGateways.join(",") || "none",
  });

  await redis.connect().catch((err) => logger.warn("[redis] not connected yet:", { detail: err.message }));

  await syncFlashSaleActivation().catch((err) => captureError(err, { msg: "[flash-sale-cron] initial sync failed:" }));

  // e2e / local safety (Phase 9): with LIVE_PROVIDERS=off no outbound request may leave for a real provider.
  if (!liveProvidersEnabled()) {
    installNetworkGuard([new URL(env.webInternalUrl).hostname]);
    logger.info("[provider-guard] live providers OFF — outbound requests to non-local hosts are blocked");
  }

  const server = app.listen(env.port, () => {
    logger.info(`API listening on http://localhost:${env.port}`);
  });

  // BullMQ-backed schedulers need Redis; wired up after listen (not awaited) so a temporarily
  // unreachable Redis never blocks the API from serving requests.
  startFlashSaleCron().catch((err) => captureError(err, { msg: "[flash-sale-cron] failed to start:" }));
  startCampaignSendWorker().catch((err) => captureError(err, { msg: "[campaign-send-worker] failed to start:" }));
  startCampaignSchedulerCron().catch((err) => captureError(err, { msg: "[campaign-scheduler-cron] failed to start:" }));
  // On the demo mirror with providers off, these two only poll Steadfast/EPS for the copied production orders — every call
  // is blocked by the network guard, so they would just log errors. Skipped there (docs/DEMO_DATA.md §5).
  if (database.role === "demo" && !liveProvidersEnabled()) {
    logger.info("[database] demo: courier-status and payment-reconciliation crons not started (providers off)");
  } else {
    startCourierStatusCron().catch((err) => captureError(err, { msg: "[courier-status-cron] failed to start:" }));
    startPaymentReconciliationCron().catch((err) => captureError(err, { msg: "[payment-reconciliation-cron] failed to start:" }));
  }
  startStorageTrashCron().catch((err) => captureError(err, { msg: "[storage-trash-cron] failed to start:" }));
  startSiteHealthRetentionCron().catch((err) => captureError(err, { msg: "[site-health-retention] failed to start:" }));
  startCheckoutLeadSweepCron().catch((err) => captureError(err, { msg: "[checkout-lead-sweep] failed to start:" }));
  startMetaCapiWorker().catch((err) => captureError(err, { msg: "[meta-capi] worker failed to start:" }));
  startOutboxWorker().catch((err) => captureError(err, { msg: "[outbox] worker failed to start:" }));
  // The customer list's read model (Blueprint V2 PERF-01): built here in the background, so the first list read after a
  // deploy doesn't pay for the whole store. Reads keep it current from then on.
  warmCustomerFacts();
  // The admin Home's heavy reports, kept warm so opening it never waits for all of them at once.
  startDashboardWarmCron().catch((err) => captureError(err, { msg: "[dashboard-warm] failed to start:" }));
  startFinanceReconciliationCron().catch((err) => captureError(err, { msg: "[finance-reconciliation-cron] failed to start:" }));
  startFinanceCommerceSyncCron().catch((err) => captureError(err, { msg: "[finance-commerce-sync-cron] failed to start:" }));
  startFinanceAutopilotCron().catch((err) => captureError(err, { msg: "[finance-autopilot-cron] failed to start:" }));
  startDailyBriefCron().catch((err) => captureError(err, { msg: "[daily-brief-cron] failed to start:" }));
  startPeriodReportCron().catch((err) => captureError(err, { msg: "[period-report-cron] failed to start:" }));
  startReportSchedulesCron().catch((err) => captureError(err, { msg: "[report-schedules-cron] failed to start:" }));
  startReviewRequestCron().catch((err) => captureError(err, { msg: "[review-request-cron] failed to start:" }));
  startCourierAutomationCron().catch((err) => captureError(err, { msg: "[courier-automation-cron] failed to start:" }));
  // Rules that act when an order has waited too long in one status (ERP OS W7).
  startAutomationWaitCron().catch((err) => captureError(err, { msg: "[automation-wait-cron] failed to start:" }));
  // Courier bridge: return lists, return progress and cancel requests logged before it existed (idempotent, our own DB only).
  backfillBridgeSignals()
    .then((r) => logger.info("[courier-bridge] backfill", { detail: JSON.stringify(r) }))
    .catch((err) => captureError(err, { msg: "[courier-bridge] backfill failed:" }));
  // The store line, heard from the server: logs rings nobody had the admin open for and rings staff phones by notification.
  startLineWatch();
  // Every call on the line from IP Call BD's call log (also the IP Call app and desk phones), with recordings.
  startPbxSync();
  startCallbackOverdue();
  startAutoConfirmCalls();
  startAutoPickup();
  startLineBalanceWatch();

  // Stop accepting new connections and let in-flight requests finish before tearing down Prisma —
  // without this, a deploy's SIGTERM could cut a request off mid-response instead of draining it.
  async function shutdown(signal: string) {
    if (shuttingDown) return;
    shuttingDown = true;
    // Off the line first, so the next process registers cleanly.
    stopLineWatch();
    stopPbxSync();
    stopCallbackOverdue();
    stopAutoConfirmCalls();
    stopAutoPickup();
    stopLineBalanceWatch();
    logger.info(`[server] ${signal} received, shutting down...`);

    const closeServer = new Promise<void>((resolve) => server.close(() => resolve()));
    const timeout = new Promise<void>((resolve) => setTimeout(resolve, 10_000));
    await Promise.race([closeServer, timeout]);

    errorStore.stop();
    await errorStore.flush();
    await prisma.$disconnect();
    process.exit(0);
  }

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

main().catch((err) => {
  captureError(err, { msg: "Failed to start server:" });
  process.exit(1);
});

// A rejection/exception outside the request lifecycle (e.g. a cron tick, a fire-and-forget
// notification) has nowhere else to go — without this it's either a silent failure (rejection) or
// an untraced hard crash (exception). Logged and exited deliberately rather than left to Node's
// default handling, which for uncaughtException is "crash with a raw stack trace and no context".
process.on("unhandledRejection", (reason) => {
  captureError(reason, { msg: "[unhandledRejection]" });
});

process.on("uncaughtException", (err) => {
  captureError(err, { msg: "[uncaughtException]" });
  // Give the error store a moment to save this one — a crash is the error the owner most needs to see.
  setTimeout(() => process.exit(1), 2000).unref();
  void errorStore.flush().finally(() => process.exit(1));
});
