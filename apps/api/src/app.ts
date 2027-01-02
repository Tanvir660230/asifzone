import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { env } from "./config/env";
import { META_WEBHOOK_PATH, metaWebhookRouter, type RawBodyRequest } from "./modules/social-inbox/meta-webhook.routes";
import { savedAnswersRouter } from "./modules/social-inbox/answers/saved-answers.routes";
import { authRouter } from "./modules/auth/auth.routes";
import { categoryRouter } from "./modules/categories/category.routes";
import { attributeRouter } from "./modules/attributes/attribute.routes";
import { catalogRouter } from "./modules/catalog/catalog.routes";
import { productRouter } from "./modules/products/product.routes";
import { orderRouter } from "./modules/orders/order.routes";
import { parcelScanRouter } from "./modules/parcel-scans/parcel-scan.routes";
import { warehouseRouter } from "./modules/warehouse/warehouse.routes";
import { couponRouter } from "./modules/coupons/coupon.routes";
import { bundleRouter } from "./modules/bundles/bundle.routes";
import { returnRequestRouter } from "./modules/return-requests/return-request.routes";
import { reviewRouter } from "./modules/reviews/review.routes";
import { redirectRouter } from "./modules/redirects/redirect.routes";
import { paymentRouter } from "./modules/payments/payment.routes";
import { paymentAdminRouter } from "./modules/payments/payment-admin.routes";
import { paymentLinkRouter } from "./modules/payments/payment-link.routes";
import { reviewLinkRouter } from "./modules/reviews/review-request.routes";
import { selfConfirmRouter } from "./modules/orders/self-confirm.routes";
import { voiceHookRouter } from "./modules/phone-calls/voice-hook.routes";
import { metricsRouter } from "./modules/metrics/metrics.routes";
import { outboxRouter } from "./modules/outbox/outbox.routes";
import { opsRouter } from "./modules/ops/ops.routes";
import { clientErrorsRouter } from "./modules/ops/client-errors.routes";
import { doorSwapRouter } from "./modules/return-requests/door-swap.routes";
import { vitalsRouter } from "./modules/ops/web-vitals.routes";
import { paymentMethodRouter } from "./modules/payment-methods/payment-method.routes";
import { flashSaleRouter } from "./modules/flash-sales/flash-sale.routes";
import { bannerRouter } from "./modules/banners/banner.routes";
import { homepageSectionRouter } from "./modules/homepage-sections/homepage-section.routes";
import { landingPageRouter } from "./modules/landing-pages/landing-page.routes";
import { productFamilyRouter } from "./modules/product-families/product-family.routes";
import { socialLinkRouter } from "./modules/social-links/social-link.routes";
import { newsletterRouter } from "./modules/newsletter/newsletter.routes";
import { feedbackRouter } from "./modules/feedback/feedback.routes";
import { customerRouter } from "./modules/customers/customer.routes";
import { adminHomeRouter } from "./modules/admin-home/admin-home.routes";
import { inboxRouter } from "./modules/inbox/inbox.routes";
import { wishlistRouter } from "./modules/wishlist/wishlist.routes";
import { cartRouter } from "./modules/cart/cart.routes";
import { checkoutLeadRouter } from "./modules/checkout-leads/checkout-lead.routes";
import { stockAlertRouter } from "./modules/stock-alerts/stock-alert.routes";
import { analyticsRouter } from "./modules/analytics/analytics.routes";
import { targetsRouter } from "./modules/targets/targets.routes";
import { tasksRouter } from "./modules/tasks/tasks.routes";
import { automationRouter } from "./modules/automation/automation.routes";
import { ownTagsRouter } from "./modules/own-tags/own-tags.routes";
import { ownFieldsRouter } from "./modules/own-fields/own-fields.routes";
import { reasonListsRouter } from "./modules/reason-lists/reason-lists.routes";
import { biRouter } from "./modules/bi/bi.routes";
import { inventoryRouter } from "./modules/inventory/inventory.routes";
import { uploadRouter } from "./modules/uploads/upload.routes";
import { auditRouter } from "./modules/audit/audit.routes";
import { storageRouter } from "./modules/storage/storage.routes";
import { notificationRouter } from "./modules/notifications/notification.routes";
import { settingsRouter } from "./modules/settings/settings.routes";
import { phoneCallsRouter } from "./modules/phone-calls/phone-calls.routes";
import { smsSettingsRouter } from "./modules/sms-settings/sms-settings.routes";
import { smsTemplateRouter } from "./modules/sms-templates/sms-template.routes";
import { aiRouter } from "./modules/ai/ai.routes";
import { campaignRouter } from "./modules/campaigns/campaign.routes";
import { courierRouter } from "./modules/courier/courier.routes";
import { shipmentRouter } from "./modules/shipments/shipment.routes";
import { checkoutV1Router } from "./modules/checkout/checkout.routes";
import { storefrontReadModelRouter } from "./modules/storefront/read-model.routes";
import { financeRouter } from "./modules/finance/finance.routes";
import { ownerBooksRouter } from "./modules/finance/owner-books.routes";
import { stockSmartRouter } from "./modules/finance/stock-smart.routes";
import { purchasingRouter } from "./modules/purchasing/purchasing.routes";
import { manufacturingRouter } from "./modules/manufacturing/manufacturing.routes";
import { errorHandler, notFoundHandler } from "./middlewares/error-handler";
import { auditMiddleware } from "./middlewares/audit";
import { csrfProtection } from "./middlewares/csrf";
import { liveProvidersEnabled } from "./lib/provider-guard";
import { correlationMiddleware } from "./middlewares/correlation";
import { asyncHandler } from "./lib/async-handler";
import { featureWriteGate } from "./middlewares/feature-write-gate";
import { adminUsageRouter } from "./modules/admin-usage/admin-usage.routes";
import { readinessReport } from "./modules/ops/readiness";
import { attentionSignals, requireOpsReadOrMonitorToken } from "./modules/ops/attention";

export const app = express();

// Trust exactly one hop: nginx is always the sole reverse proxy in front of this app (in Docker
// Compose in prod; no proxy at all in local dev, where this is a no-op). Without it, express-rate-limit
// can't tell real client IPs apart behind the proxy — every request looks like it comes from nginx.
app.set("trust proxy", 1);

app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
app.use(cors({ origin: env.webOrigin, credentials: true }));
app.use(
  express.json({
    limit: "2mb",
    // Meta signs the exact bytes it sent (X-Hub-Signature-256); keep them for the webhook only.
    verify: (req, _res, buf) => {
      if (req.url?.startsWith(META_WEBHOOK_PATH)) (req as RawBodyRequest).rawBody = buf;
    },
  }),
);
app.use(express.urlencoded({ extended: true })); // SSLCommerz posts callbacks as form-encoded
app.use(cookieParser());
// Phase 11: correlation ID + one structured line per request (replaces morgan). After the parsers — see the middleware.
app.use(correlationMiddleware);
app.use(csrfProtection);
app.use(auditMiddleware);

app.use(`/${env.uploadsDir}`, express.static(env.uploadsDir, { maxAge: "30d" }));

// `liveProviders` lets e2e tooling refuse to run against an API that could reach real providers (Phase 9).
app.get("/health", (_req, res) => res.json({ status: "ok", liveProviders: liveProvidersEnabled() }));
// Phase 11 readiness: PostgreSQL + Redis + outbox dispatcher; 503 until all are healthy (the deploy gate polls this).
app.get(
  "/health/ready",
  asyncHandler(async (_req, res) => {
    const report = await readinessReport();
    res.status(report.ready ? 200 : 503).json(report);
  }),
);

// Owner-switchable admin modules: a module switched off takes no new changes (Settings › Admin features).
app.use(featureWriteGate);
app.use("/api/auth", authRouter);
app.use("/api/categories", categoryRouter);
app.use("/api/attributes", attributeRouter);
app.use("/api/catalog", catalogRouter);
app.use("/api/products", productRouter);
app.use("/api/orders", orderRouter);
app.use("/api/door-swaps", doorSwapRouter);
app.use("/api/parcel-scans", parcelScanRouter);
app.use("/api/warehouse", warehouseRouter);
app.use("/api/coupons", couponRouter);
app.use("/api/bundles", bundleRouter);
app.use("/api/return-requests", returnRequestRouter);
app.use("/api/reviews", reviewRouter);
app.use("/api/redirects", redirectRouter);
app.use("/api/payments", paymentRouter);
app.use("/api/payment-admin", paymentAdminRouter);
app.use("/api/pay", paymentLinkRouter);
app.use("/api/review-link", reviewLinkRouter);
app.use("/api/order-confirm", selfConfirmRouter);
app.use("/api/ipcall/voice-hook", voiceHookRouter);
app.use("/api/payment-methods", paymentMethodRouter);
app.use("/api/flash-sales", flashSaleRouter);
app.use("/api/banners", bannerRouter);
app.use("/api/homepage-sections", homepageSectionRouter);
app.use("/api/landing-pages", landingPageRouter);
app.use("/api/product-families", productFamilyRouter);
app.use("/api/social-links", socialLinkRouter);
app.use("/api/newsletter", newsletterRouter);
app.use("/api/feedback", feedbackRouter);
app.use("/api/customers", customerRouter);
app.use("/api/wishlist", wishlistRouter);
app.use("/api/cart", cartRouter);
app.use("/api/checkout-leads", checkoutLeadRouter);
app.use("/api/stock-alerts", stockAlertRouter);
app.use("/api/analytics", analyticsRouter);
app.use("/api/targets", targetsRouter);
app.use("/api/tasks", tasksRouter);
app.use("/api/automation", automationRouter);
app.use("/api/reason-lists", reasonListsRouter);
app.use("/api/own-tags", ownTagsRouter);
app.use("/api/own-fields", ownFieldsRouter);
app.use("/api/bi", biRouter);
app.use("/api/inventory", inventoryRouter);
app.use("/api/uploads", uploadRouter);
app.use("/api/audit-logs", auditRouter);
app.use("/api/admin-usage", adminUsageRouter);
app.use("/api/storage", storageRouter);
app.use("/api/notifications", notificationRouter);
app.use("/api/settings", settingsRouter);
app.use("/api/phone-calls", phoneCallsRouter);
app.use("/api/sms-settings", smsSettingsRouter);
app.use("/api/sms-templates", smsTemplateRouter);
app.use("/api/ai", aiRouter);
app.use("/api/campaigns", campaignRouter);
app.use("/api/courier", courierRouter);
app.use("/api/shipments", shipmentRouter);

// Versioned API (TARGET_ARCHITECTURE §13): new endpoints land under /api/v1; existing /api routes are unchanged.
app.use("/api/v1/checkout", checkoutV1Router);
app.use("/api/v1/storefront/read-model", storefrontReadModelRouter);
app.use("/api/v1/metrics", metricsRouter);
app.use("/api/v1/outbox", outboxRouter);
app.use("/api/v1/admin/conversations", inboxRouter);
app.use(META_WEBHOOK_PATH, metaWebhookRouter);
app.use("/api/v1/admin/saved-answers", savedAnswersRouter);
app.use("/api/v1/admin", adminHomeRouter);
// Financial Core (docs/FINANCE_PHASE_1.md §6): the books of the business — OWNER-only finance.* permissions.
app.use("/api/v1/finance", financeRouter);
app.use("/api/v1/finance", ownerBooksRouter);
app.use("/api/v1/finance", stockSmartRouter);
// Financial Core Phase 4 (docs/FINANCE_PHASE_4.md): purchasing, suppliers / AP and inventory costing.
app.use("/api/v1/purchasing", purchasingRouter);
app.use("/api/v1/manufacturing", manufacturingRouter);
// Phase 11: counts-only attention signals — an admin with ops.read, or an external monitor with OPS_MONITOR_TOKEN.
// Mounted before the ops router (whose router-level requireAdmin would otherwise run first).
app.get(
  "/api/v1/ops/attention",
  requireOpsReadOrMonitorToken,
  asyncHandler(async (_req, res) => {
    res.json(await attentionSignals());
  }),
);
app.use("/api/v1/ops", opsRouter);
// Site health: the browser's own crash reports and real-visitor speed samples (public beacons).
app.use("/api/v1/client-errors", clientErrorsRouter);
app.use("/api/v1/vitals", vitalsRouter);

app.use(notFoundHandler);
app.use(errorHandler);
