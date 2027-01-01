import * as stockLots from "../../domain/stock/stock-lots.service";
import * as insights from "../../domain/stock/stock-insights.service";
import { buyPlan } from "../../domain/stock/buy-plan.service";
import { z } from "zod";
import { fixHistoryGaps, stockDataHealth } from "../../domain/stock/data-health.service";
import { searchCountCatalog } from "../../domain/stock/count-catalog";
import { Router, type NextFunction, type Request, type Response } from "express";
import {
  cashCountCreateSchema,
  cashCountListQuerySchema,
  custodianUpdateSchema,
  custodyExpenseSchema,
  handoverCreateSchema,
  handoverRejectSchema,
  moneyMapQuerySchema,
  ownerPaidExpenseSchema,
  addCostSchema,
  undoCostSchema,
  courierPayoutImportSchema,
  courierRateCardSchema,
  courierReconciliationQuerySchema,
  gatewayFeeRateSchema,
  adCampaignCreateSchema,
  adCampaignListQuerySchema,
  adCampaignArchiveSchema,
  adConfirmZeroSchema,
  adCampaignUpdateSchema,
  adSpendDaySchema,
  adPeriodSpendSchema,
  metaSpendImportSchema,
  prepaidCreateSchema,
  prepaidUpdateSchema,
  packingRuleCreateSchema,
  packingRuleUpdateSchema,
  landedCostCreateSchema,
  quickRefillSchema,
  profitQuerySchema,
  courierClaimCreateSchema,
  courierClaimSettleSchema,
  landedCostCancelSchema,
  adCsvImportSchema,
  verificationSetSchema,
  verificationListQuerySchema,
  expenseAllocationSchema,
  smsBalanceSchema,
  stockCountSchema,
  materialRollOpenSchema,
  materialRollFinishSchema,
  financeCenterSettingsSchema,
  financeAutopilotSchema,
  ownerHomeQuerySchema,
  stockPurchaseSchema,
  stockOrderSchema,
  stockDeliverySchema,
  ownerRepaySchema,
  purchaseDuplicateCheckSchema,
  stockPurchaseListQuerySchema,
  stockPurchaseFinishSchema,
  stockCountsSchema,
  countLineUpdateSchema,
  countOpsSchema,
  countSessionAddLinesSchema,
  countSessionRenameSchema,
  countSessionUnknownItemSchema,
  createCountSessionSchema,
  createGoodsInSchema,
  updateGoodsInSchema,
  goodsInLinesSchema,
  finishGoodsInSchema,
  stockValueCorrectionSchema,
  stockPolicySchema,
  stockFillSchema,
  stockingSchema,
  costProfileSchema,
  costProfileScopeParams,
} from "@clothing-brand/shared";
import * as center from "../../domain/finance/finance-center.service";
import * as autopilot from "../../domain/finance/autopilot.service";
import { ownerHome } from "../../domain/finance/owner-home.service";
import * as stockCheck from "../../domain/finance/stock-check.service";
import { prisma } from "../../config/prisma";
import { AppError } from "../../lib/app-error";
import { getFinanceContext } from "../../domain/finance/finance-context";
import { requireAdmin, requirePermission } from "../../middlewares/require-admin";
import { validate } from "../../middlewares/validate";
import { asyncHandler } from "../../lib/async-handler";
import { idempotencyKeyOf } from "../orders/order.controller";
import { actorOf } from "./finance.routes";
import type { FinanceViewer } from "../../domain/finance/finance-values";
import * as custody from "../../domain/finance/custody.service";
import * as ownerAdvances from "../../domain/finance/owner-advances.service";
import * as rateCards from "../../domain/finance/rate-cards.service";
import * as courierPayouts from "../../domain/finance/courier-payouts.service";
import * as ads from "../../domain/finance/ads.service";
import * as prepaid from "../../domain/finance/prepaid.service";
import * as packaging from "../../domain/finance/packaging.service";
import { syncOwnerBooks } from "../../domain/finance/owner-books-sync";
import * as landed from "../../domain/finance/landed-costs.service";
import * as refill from "../../domain/manufacturing/quick-refill.service";
import * as profit from "../../domain/finance/profit.service";
import { spending } from "../../domain/finance/spending.service";
import * as claims from "../../domain/finance/courier-claims.service";
import { markUnmatchedAsOutsideSales } from "../../domain/finance/settlements.service";
import * as stockPurchases from "../../domain/stock/purchase.service";
import * as stockOrders from "../../domain/stock/order.service";
import { recordWaste, stockWasteSchema } from "../../domain/stock/waste.service";
import { materialUsage } from "../../domain/stock/material-usage.service";
import * as stockCounts from "../../domain/stock/count.service";
import * as countSessions from "../../domain/stock/count-session.service";
import { finalizeCountSession } from "../../domain/stock/count-session-final";
import { cycleSuggestions } from "../../domain/stock/cycle-count";
import * as goodsIn from "../../domain/stock/goods-in.service";
import type { FinanceActor } from "../../domain/finance/finance-audit";
import { correctStockValues } from "../../domain/finance/stock-value-correction.service";
import { setStockPolicy, stockHub } from "../../domain/stock/stock-hub.service";
import { recordFill } from "../../domain/stock/fill.service";
import { getStocking, setStocking } from "../../domain/stock/stocking.service";
import { productionHome } from "../../domain/stock/production-home.service";
import { productKit } from "../../domain/stock/kit.service";
import * as costSheets from "../../domain/finance/cost-sheet.service";
import { stockTrace } from "../../domain/stock/trace.service";
import * as addCost from "../../domain/finance/add-cost.service";
import * as costReceipts from "../../domain/finance/cost-receipts.service";
import { privateFileUpload } from "../uploads/upload.middleware";

/**
 * The owner's-books API (docs/FINANCE_OWNER_BOOKS.md), mounted beside the finance router at /api/v1/finance. Every route
 * states its permission; finance records its own audit trail inside each operation's transaction.
 */
export const ownerBooksRouter = Router();

ownerBooksRouter.use(requireAdmin);
ownerBooksRouter.use((_req: Request, res: Response, next: NextFunction) => {
  res.locals.auditHandled = true;
  next();
});

const id = (req: Request) => req.params.id!;
const viewerOf = (req: Request): FinanceViewer => ({ sensitive: req.admin!.permissions.includes("finance.sensitive") });

// ── who holds the money (§2) ────────────────────────────────────────────────────────────────────────────────────────
ownerBooksRouter.get("/owner-home", requirePermission("finance.read"), validate(ownerHomeQuerySchema, "query"), asyncHandler(async (req, res) => res.json(await ownerHome(req.query as never, viewerOf(req)))));
ownerBooksRouter.get("/money-map", requirePermission("finance.read"), validate(moneyMapQuerySchema, "query"), asyncHandler(async (req, res) => res.json(await custody.moneyMap(req.query as never, viewerOf(req)))));
ownerBooksRouter.put("/financial-accounts/:id/custodian", requirePermission("finance.configure"), validate(custodianUpdateSchema), asyncHandler(async (req, res) => res.json(await custody.setCustodian(id(req), req.body, await actorOf(req)))));
// Owner decision Q-F: what is owed back to the owner, line by line, and "Repay owner" (owner-only, like his money in/out).
ownerBooksRouter.get("/equity/owner/advances", requirePermission("finance.sensitive"), asyncHandler(async (_req, res) => res.json(await ownerAdvances.listOwnerAdvances())));
ownerBooksRouter.post("/equity/owner/repay", requirePermission("finance.sensitive"), validate(ownerRepaySchema), asyncHandler(async (req, res) => {
  const r = await ownerAdvances.repayOwner(req.body, await actorOf(req), idempotencyKeyOf(req));
  res.status(r.replayed ? 200 : 201).json(r);
}));
ownerBooksRouter.get("/custody/me", requirePermission("finance.custody"), asyncHandler(async (req, res) => res.json(await custody.myCustody(await actorOf(req)))));
ownerBooksRouter.post("/custody/handovers", requirePermission("finance.custody"), validate(handoverCreateSchema), asyncHandler(async (req, res) => {
  const r = await custody.requestHandover(req.body, await actorOf(req), idempotencyKeyOf(req));
  res.status(r.replayed ? 200 : 201).json(r);
}));
ownerBooksRouter.post("/custody/handovers/:id/confirm", requirePermission("finance.custody"), asyncHandler(async (req, res) => res.json(await custody.confirmHandover(id(req), await actorOf(req)))));
ownerBooksRouter.post("/custody/handovers/:id/reject", requirePermission("finance.custody"), validate(handoverRejectSchema), asyncHandler(async (req, res) => res.json(await custody.rejectHandover(id(req), req.body.reason, await actorOf(req)))));
ownerBooksRouter.get("/custody/cash-counts", requirePermission("finance.custody"), validate(cashCountListQuerySchema, "query"), asyncHandler(async (req, res) => res.json(await custody.listCashCounts(req.query as never, await actorOf(req)))));
ownerBooksRouter.post("/custody/cash-counts", requirePermission("finance.custody"), validate(cashCountCreateSchema), asyncHandler(async (req, res) => {
  const r = await custody.recordCashCount(req.body, await actorOf(req), idempotencyKeyOf(req));
  res.status(r.replayed ? 200 : 201).json(r);
}));
ownerBooksRouter.post("/custody/expenses", requirePermission("finance.custody"), validate(custodyExpenseSchema), asyncHandler(async (req, res) => {
  const r = await custody.custodyExpense(req.body, await actorOf(req), idempotencyKeyOf(req));
  res.status(r.replayed ? 200 : 201).json(r);
}));
ownerBooksRouter.post("/expenses/owner-paid", requirePermission("finance.transact"), validate(ownerPaidExpenseSchema), asyncHandler(async (req, res) => {
  const r = await custody.ownerPaidExpense(req.body, await actorOf(req), idempotencyKeyOf(req));
  res.status(r.replayed ? 200 : 201).json(r);
}));

// ── courier & gateway charges (§3–§4) ───────────────────────────────────────────────────────────────────────────────
ownerBooksRouter.get("/rate-cards", requirePermission("finance.read"), asyncHandler(async (_req, res) => res.json(await rateCards.listRateCards())));
ownerBooksRouter.put("/rate-cards/courier", requirePermission("finance.configure"), validate(courierRateCardSchema), asyncHandler(async (req, res) => res.json(await rateCards.saveRateCard(req.body, await actorOf(req)))));
ownerBooksRouter.delete("/rate-cards/courier/:id", requirePermission("finance.configure"), asyncHandler(async (req, res) => {
  await rateCards.deleteRateCard(id(req), await actorOf(req));
  res.status(204).end();
}));
ownerBooksRouter.put("/rate-cards/gateway", requirePermission("finance.configure"), validate(gatewayFeeRateSchema), asyncHandler(async (req, res) => res.json(await rateCards.saveGatewayRate(req.body, await actorOf(req)))));
ownerBooksRouter.delete("/rate-cards/gateway/:id", requirePermission("finance.configure"), asyncHandler(async (req, res) => {
  await rateCards.deleteGatewayRate(id(req), await actorOf(req));
  res.status(204).end();
}));
ownerBooksRouter.get("/courier/reconciliation", requirePermission("finance.read"), validate(courierReconciliationQuerySchema, "query"), asyncHandler(async (req, res) => res.json(await courierPayouts.courierReconciliation(req.query as never))));
ownerBooksRouter.post("/courier/payouts/import", requirePermission("finance.transact"), validate(courierPayoutImportSchema), asyncHandler(async (req, res) => res.json(await courierPayouts.importCourierPayouts(req.body, await actorOf(req)))));

// ── advertising (§5) ────────────────────────────────────────────────────────────────────────────────────────────────
ownerBooksRouter.get("/ads/campaigns", requirePermission("finance.read"), validate(adCampaignListQuerySchema, "query"), asyncHandler(async (req, res) => res.json(await ads.listCampaigns(req.query as never))));
ownerBooksRouter.post("/ads/campaigns", requirePermission("finance.transact"), validate(adCampaignCreateSchema), asyncHandler(async (req, res) => res.status(201).json(await ads.createCampaign(req.body, await actorOf(req)))));
ownerBooksRouter.patch("/ads/campaigns/:id", requirePermission("finance.transact"), validate(adCampaignUpdateSchema), asyncHandler(async (req, res) => res.json(await ads.updateCampaign(id(req), req.body, await actorOf(req)))));
ownerBooksRouter.put("/ads/campaigns/:id/spend", requirePermission("finance.transact"), validate(adSpendDaySchema), asyncHandler(async (req, res) => {
  await ads.recordDaySpend(id(req), req.body, await actorOf(req));
  res.json({ ok: true });
}));
// Blueprint P0.7 (Q-E): archive takes a campaign out of the month-end check; a confirmed zero needs finance.post + a reason.
ownerBooksRouter.post("/ads/campaigns/:id/archive", requirePermission("finance.transact"), validate(adCampaignArchiveSchema), asyncHandler(async (req, res) => res.json(await ads.setCampaignArchived(id(req), req.body, await actorOf(req)))));
ownerBooksRouter.post("/ads/campaigns/:id/confirm-zero", requirePermission("finance.post"), validate(adConfirmZeroSchema), asyncHandler(async (req, res) => res.json(await ads.confirmZeroSpendDays(id(req), req.body, await actorOf(req)))));
ownerBooksRouter.put("/ads/campaigns/:id/period-spend", requirePermission("finance.transact"), validate(adPeriodSpendSchema), asyncHandler(async (req, res) => res.json(await ads.recordPeriodSpend(id(req), req.body, await actorOf(req)))));
ownerBooksRouter.post("/ads/import-meta", requirePermission("finance.transact"), validate(metaSpendImportSchema), asyncHandler(async (req, res) => res.json(await ads.importMetaSpend(req.body, await actorOf(req)))));
ownerBooksRouter.post("/ads/import-tiktok", requirePermission("finance.transact"), validate(metaSpendImportSchema), asyncHandler(async (req, res) => res.json(await ads.importTikTokSpend(req.body, await actorOf(req)))));

// ── prepaid costs (§6.1) ────────────────────────────────────────────────────────────────────────────────────────────
ownerBooksRouter.get("/prepaid", requirePermission("finance.read"), asyncHandler(async (_req, res) => res.json(await prepaid.listPrepaid())));
ownerBooksRouter.post("/prepaid", requirePermission("finance.transact"), validate(prepaidCreateSchema), asyncHandler(async (req, res) => {
  const r = await prepaid.createPrepaid(req.body, await actorOf(req), idempotencyKeyOf(req));
  res.status(r.replayed ? 200 : 201).json(r);
}));
ownerBooksRouter.patch("/prepaid/:id", requirePermission("finance.transact"), validate(prepaidUpdateSchema), asyncHandler(async (req, res) => res.json(await prepaid.updatePrepaid(id(req), req.body, await actorOf(req)))));

// ── packaging (§6.2) ────────────────────────────────────────────────────────────────────────────────────────────────
ownerBooksRouter.get("/packaging", requirePermission("finance.read"), asyncHandler(async (_req, res) => res.json(await packaging.packagingOverview())));
ownerBooksRouter.post("/packaging/rules", requirePermission("finance.configure"), validate(packingRuleCreateSchema), asyncHandler(async (req, res) => res.status(201).json(await packaging.createPackingRule(req.body, await actorOf(req)))));
ownerBooksRouter.patch("/packaging/rules/:id", requirePermission("finance.configure"), validate(packingRuleUpdateSchema), asyncHandler(async (req, res) => res.json(await packaging.setPackingRuleActive(id(req), req.body.isActive, await actorOf(req)))));

// ── everything that books itself, now (the finance sync cron runs it every 5 minutes) ──────────────────────────────
ownerBooksRouter.post("/owner-books/sync", requirePermission("finance.reconcile"), asyncHandler(async (_req, res) => res.json(await syncOwnerBooks())));

// ── landed costs (§7.1) and quick refills (§7.2) ────────────────────────────────────────────────────────────────────
ownerBooksRouter.get("/landed-costs", requirePermission("finance.read"), asyncHandler(async (_req, res) => res.json(await landed.listLandedCosts())));
ownerBooksRouter.get("/landed-costs/receipts", requirePermission("purchasing.read"), asyncHandler(async (_req, res) => res.json(await landed.receiptsForLandedCost())));
ownerBooksRouter.post("/landed-costs", requirePermission("finance.transact"), validate(landedCostCreateSchema), asyncHandler(async (req, res) => {
  const r = await landed.createLandedCost(req.body, await actorOf(req), idempotencyKeyOf(req));
  res.status(r.replayed ? 200 : 201).json(r);
}));
ownerBooksRouter.get("/quick-refills", requirePermission("manufacturing.read"), asyncHandler(async (_req, res) => res.json(await refill.listQuickRefills())));
ownerBooksRouter.post("/quick-refills", requirePermission("manufacturing.approve"), validate(quickRefillSchema), asyncHandler(async (req, res) => {
  const r = await refill.quickRefill(req.body, await actorOf(req), idempotencyKeyOf(req));
  res.status(r.replayed ? 200 : 201).json(r);
}));

// ── profit (§8) and the launch weeks before the books (§9) ──────────────────────────────────────────────────────────
ownerBooksRouter.get("/profit", requirePermission("finance.read"), validate(profitQuerySchema, "query"), asyncHandler(async (req, res) => res.json(await profit.profitReport(req.query as never, viewerOf(req)))));
ownerBooksRouter.get("/profit/daily", requirePermission("finance.read"), validate(profitQuerySchema, "query"), asyncHandler(async (req, res) => res.json(await profit.profitByDay(req.query as never))));
// Everything spent in a period, by day (docs/FINANCE_SPENDING.md).
// Add cost (docs/FINANCE_ADD_COST.md): one form for anything paid for, and taking one back out.
ownerBooksRouter.get("/costs/options", requirePermission("finance.read"), asyncHandler(async (req, res) => res.json(await addCost.addCostOptions(await actorOf(req)))));
ownerBooksRouter.post("/costs", requirePermission("finance.transact"), validate(addCostSchema), asyncHandler(async (req, res) => {
  const r = await addCost.addCost(req.body, await actorOf(req), idempotencyKeyOf(req));
  res.status(r.replayed ? 200 : 201).json(r);
}));
ownerBooksRouter.post("/costs/undo", requirePermission("finance.transact"), validate(undoCostSchema), asyncHandler(async (req, res) => res.json(await addCost.undoCost(req.body, await actorOf(req)))));
// its receipt: a photo or a PDF, private (read and removed through /files/:id). Multipart: `file`.
ownerBooksRouter.get("/costs/:source/:id/files", requirePermission("finance.read"), asyncHandler(async (req, res) => res.json(await costReceipts.listCostReceipts(req.params.source!, id(req)))));
ownerBooksRouter.post("/costs/:source/:id/files", requirePermission("finance.transact"), privateFileUpload.single("file"), asyncHandler(async (req, res) => {
  if (!req.file) throw AppError.badRequest("Choose a file");
  res.status(201).json(await costReceipts.addCostReceipt(req.params.source!, id(req), { originalName: req.file.originalname, buffer: req.file.buffer }, await actorOf(req)));
}));
ownerBooksRouter.get("/spending", requirePermission("finance.read"), validate(profitQuerySchema, "query"), asyncHandler(async (req, res) => res.json(await spending(req.query as never))));
ownerBooksRouter.get("/profit/monthly", requirePermission("finance.read"), asyncHandler(async (_req, res) => res.json(await profit.profitByMonth())));
ownerBooksRouter.get("/profit/launch", requirePermission("finance.read"), validate(profitQuerySchema, "query"), asyncHandler(async (req, res) => res.json(await profit.launchReport(req.query as never))));

// ── courier claims for lost parcels (§3.5); cancelling a landed cost (§7.1) ─────────────────────────────────────────
ownerBooksRouter.get("/courier/claims", requirePermission("finance.read"), asyncHandler(async (_req, res) => res.json(await claims.listClaims())));
ownerBooksRouter.post("/courier/claims", requirePermission("finance.transact"), validate(courierClaimCreateSchema), asyncHandler(async (req, res) => res.status(201).json(await claims.openClaim(req.body, await actorOf(req)))));
ownerBooksRouter.post("/courier/claims/:id/settle", requirePermission("finance.transact"), validate(courierClaimSettleSchema), asyncHandler(async (req, res) => res.json(await claims.settleClaim(id(req), req.body, await actorOf(req), idempotencyKeyOf(req)))));
ownerBooksRouter.post("/landed-costs/:id/cancel", requirePermission("finance.post"), validate(landedCostCancelSchema), asyncHandler(async (req, res) => res.json(await landed.cancelLandedCost(id(req), req.body.reason, await actorOf(req)))));
ownerBooksRouter.post("/settlements/:id/outside-sales", requirePermission("finance.transact"), asyncHandler(async (req, res) => res.json(await markUnmatchedAsOutsideSales(id(req), await actorOf(req)))));

// ── Finance Center (docs/FINANCE_CENTER.md) ───────────────────────────────────────────────────────────────────────────
ownerBooksRouter.post("/ads/import-csv", requirePermission("finance.transact"), validate(adCsvImportSchema), asyncHandler(async (req, res) => res.json(await ads.importAdCsv(req.body, await actorOf(req)))));
ownerBooksRouter.get("/center/summary", requirePermission("finance.read"), asyncHandler(async (_req, res) => res.json(await center.financeCenterSummary())));
ownerBooksRouter.get("/center/verifications", requirePermission("finance.read"), validate(verificationListQuerySchema, "query"), asyncHandler(async (req, res) => res.json(await center.listVerifications(req.query as never))));
ownerBooksRouter.put("/center/verifications", requirePermission("finance.post"), validate(verificationSetSchema), asyncHandler(async (req, res) => res.json(await center.setVerification(req.body, await actorOf(req)))));
ownerBooksRouter.get("/center/allocations", requirePermission("finance.read"), asyncHandler(async (_req, res) => res.json(await center.listAwaitingAllocation())));
ownerBooksRouter.put("/center/allocations/:id", requirePermission("finance.post"), validate(expenseAllocationSchema), asyncHandler(async (req, res) => res.json(await center.setExpenseAllocations(id(req), req.body.lines, await actorOf(req)))));
ownerBooksRouter.get("/center/renewals", requirePermission("finance.read"), asyncHandler(async (_req, res) => res.json({ renewals: await center.listRenewals() })));
ownerBooksRouter.get("/center/sms", requirePermission("finance.read"), asyncHandler(async (_req, res) => res.json(await center.smsStatus())));
ownerBooksRouter.post("/center/sms/balance", requirePermission("finance.transact"), validate(smsBalanceSchema), asyncHandler(async (req, res) => res.status(201).json({ id: await center.recordSmsBalance(req.body, await actorOf(req)) })));
ownerBooksRouter.get("/center/settings", requirePermission("finance.read"), asyncHandler(async (_req, res) => {
  const { business } = await getFinanceContext();
  res.json(center.centerSettingsDto(await prisma.financeBusiness.findUniqueOrThrow({ where: { id: business.id }, select: center.CENTER_SETTINGS_SELECT })));
}));
ownerBooksRouter.patch("/center/settings", requirePermission("finance.configure"), validate(financeCenterSettingsSchema), asyncHandler(async (req, res) => res.json(await center.updateFinanceCenterSettings(req.body, await actorOf(req)))));

// ── autopilot (§15): payouts, owner drawings, Meta spend and profit shares, every morning and evening ──────────────────
ownerBooksRouter.get("/center/autopilot", requirePermission("finance.read"), asyncHandler(async (_req, res) => res.json(await autopilot.getAutopilotSettings())));
ownerBooksRouter.patch("/center/autopilot", requirePermission("finance.sensitive"), validate(financeAutopilotSchema), asyncHandler(async (req, res) => res.json(await autopilot.updateAutopilotSettings(req.body, await actorOf(req)))));
ownerBooksRouter.post("/center/autopilot/run", requirePermission("finance.sensitive"), asyncHandler(async (req, res) => res.json(await autopilot.runAutopilot(await actorOf(req)))));

// ── Stock check: counts and rolls (docs/FINANCE_CENTER.md §7) ─────────────────────────────────────────────────────────
ownerBooksRouter.get("/center/stock-check", requirePermission("finance.read"), asyncHandler(async (_req, res) => res.json(await stockCheck.stockCheck())));
ownerBooksRouter.post("/center/stock-counts", requirePermission("finance.transact"), validate(stockCountSchema), asyncHandler(async (req, res) => res.status(201).json(await stockCheck.recordStockCount(req.body, await actorOf(req)))));
ownerBooksRouter.get("/center/rolls", requirePermission("finance.read"), asyncHandler(async (_req, res) => res.json(await stockCheck.listRolls())));
ownerBooksRouter.post("/center/rolls", requirePermission("finance.transact"), validate(materialRollOpenSchema), asyncHandler(async (req, res) => res.status(201).json(await stockCheck.openRoll(req.body, await actorOf(req)))));
ownerBooksRouter.post("/center/rolls/:id/finish", requirePermission("finance.transact"), validate(materialRollFinishSchema), asyncHandler(async (req, res) => res.json(await stockCheck.finishRoll(id(req), req.body, await actorOf(req)))));

// ── Stock hub (docs/STOCK_HUB.md): Bought · Counted · the overview ─────────────────────────────────────────────────────
// Bought posts a receipt (purchasing.receive — the service also asks for purchasing.approve, ap.manage and
// finance.transact, which the composition needs, and finance.sensitive when the owner's own money pays); retries with the
// same Idempotency-Key resume or replay. Amounts and unit costs in the list only with costing.read.
const canSeeCost = (req: Request) => req.admin!.permissions.includes("costing.read");
ownerBooksRouter.get("/stock/purchases", requirePermission("purchasing.read"), validate(stockPurchaseListQuerySchema, "query"), asyncHandler(async (req, res) => res.json(await stockPurchases.listPurchases(req.query as never, { canSeeCost: canSeeCost(req) }))));
ownerBooksRouter.get("/stock/purchases/:id", requirePermission("purchasing.read"), asyncHandler(async (req, res) => res.json(await stockPurchases.getPurchase(id(req), { canSeeCost: canSeeCost(req) }))));
// Blueprint P0.3: the duplicate-purchase warning, asked before saving (a warning only — the save is never refused).
ownerBooksRouter.post("/stock/purchases/duplicate-check", requirePermission("purchasing.receive"), validate(purchaseDuplicateCheckSchema), asyncHandler(async (req, res) => res.json(await stockPurchases.checkPurchaseDuplicates(req.body))));
ownerBooksRouter.post("/stock/purchases", requirePermission("purchasing.receive"), validate(stockPurchaseSchema), asyncHandler(async (req, res) => {
  const r = await stockPurchases.recordPurchase(req.body, await actorOf(req), idempotencyKeyOf(req));
  res.status(r.replayed ? 200 : 201).json(r);
}));
// docs/MATERIALS_PURCHASING.md §4: ordered, not yet arrived — a purchase order (no stock, no money), the orders still to
// arrive, and a delivery against one (receipt; the bill now or later; extras). Idempotent by the Idempotency-Key.
// docs/MATERIALS_PURCHASING.md §5: material broken outside a fill (idempotent), and the packing rules a product's parcels take.
ownerBooksRouter.post("/stock/waste", requirePermission("inventory.adjust"), validate(stockWasteSchema), asyncHandler(async (req, res) => {
  const r = await recordWaste(req.body, await actorOf(req), idempotencyKeyOf(req));
  res.status(r.replayed ? 200 : 201).json(r);
}));
ownerBooksRouter.get("/stock/products/:id/packaging", requirePermission("inventory.read"), asyncHandler(async (req, res) => res.json(await packaging.packagingForProduct(id(req)))));
// docs/MATERIALS_PURCHASING.md §6: where each material went in a month (read-only).
ownerBooksRouter.get("/stock/reports/material-usage", requirePermission("inventory.read"), asyncHandler(async (req, res) => res.json(await materialUsage(String(req.query.month ?? "")))));
ownerBooksRouter.get("/stock/orders/expected", requirePermission("purchasing.read"), asyncHandler(async (_req, res) => res.json(await stockOrders.listExpected())));
ownerBooksRouter.post("/stock/orders", requirePermission("purchasing.manage"), validate(stockOrderSchema), asyncHandler(async (req, res) => {
  const r = await stockOrders.orderStockPurchase(req.body, await actorOf(req), idempotencyKeyOf(req));
  res.status(r.replayed ? 200 : 201).json(r);
}));
ownerBooksRouter.post("/stock/orders/:id/deliveries", requirePermission("purchasing.receive"), validate(stockDeliverySchema), asyncHandler(async (req, res) => {
  const r = await stockOrders.receiveDelivery(id(req), req.body, await actorOf(req), idempotencyKeyOf(req));
  res.status(r.replayed ? 200 : 201).json(r);
}));
// A purchase stuck mid-way: the remaining steps, from the same or (nothing paid yet) another account. Idempotent.
ownerBooksRouter.post("/stock/purchases/:id/finish", requirePermission("purchasing.receive"), validate(stockPurchaseFinishSchema), asyncHandler(async (req, res) => {
  const r = await stockPurchases.finishPurchase(id(req), req.body, await actorOf(req));
  res.status(r.replayed ? 200 : 201).json(r);
}));
// Counted: what is on the shelf (inventory.adjust — who may correct stock); a shortfall needs its reason, a difference
// is booked at the running average.
// The owner's stock value correction (docs/STOCK_HUB.md §12): a preview, then the change against opening balance equity.
ownerBooksRouter.post("/stock/value-corrections", requirePermission("costing.adjust"), validate(stockValueCorrectionSchema), asyncHandler(async (req, res) => {
  const r = await correctStockValues(req.body, await actorOf(req), idempotencyKeyOf(req));
  res.status(r.committed && !r.replayed ? 201 : 200).json(r);
}));
ownerBooksRouter.post("/stock/counts", requirePermission("inventory.adjust"), validate(stockCountsSchema), asyncHandler(async (req, res) => {
  const r = await stockCounts.recordCounts(req.body, await actorOf(req), idempotencyKeyOf(req));
  res.status(r.replayed ? 200 : 201).json(r);
}));
// Count sessions (count-session.service): staff count on a phone into a draft (blind), the owner or a manager makes it final.
const countViewer = (req: Request) => ({ adminId: req.admin!.adminId, permissions: req.admin!.permissions });
const countActor = async (req: Request) => (await actorOf(req)) as FinanceActor & { type: "ADMIN" };
ownerBooksRouter.get("/stock/count-sessions", requirePermission("inventory.adjust"), asyncHandler(async (_req, res) => res.json(await countSessions.listCountSessions())));
// Goods in (goods-in.service.ts): a supplier's delivery counted in. Counting itself uses the count-session routes below.
ownerBooksRouter.get("/stock/goods-in", requirePermission("inventory.adjust"), asyncHandler(async (_req, res) => res.json(await goodsIn.listGoodsIn())));
ownerBooksRouter.post("/stock/goods-in", requirePermission("purchasing.receive"), validate(createGoodsInSchema), asyncHandler(async (req, res) => res.status(201).json(await goodsIn.createGoodsIn(req.body, await countActor(req)))));
ownerBooksRouter.patch("/stock/goods-in/:id", requirePermission("purchasing.receive"), validate(updateGoodsInSchema), asyncHandler(async (req, res) => {
  await goodsIn.updateGoodsIn(id(req), req.body);
  res.status(204).end();
}));
ownerBooksRouter.put("/stock/goods-in/:id/lines", requirePermission("purchasing.receive"), validate(goodsInLinesSchema), asyncHandler(async (req, res) => {
  await goodsIn.setGoodsInLines(id(req), req.body);
  res.status(204).end();
}));
ownerBooksRouter.post("/stock/goods-in/:id/finish", requirePermission("purchasing.receive"), validate(finishGoodsInSchema), asyncHandler(async (req, res) => res.json(await goodsIn.finishGoodsIn(id(req), req.body, await countActor(req)))));
ownerBooksRouter.get("/stock/count-sessions/suggestions", requirePermission("inventory.adjust"), asyncHandler(async (_req, res) => res.json({ items: await cycleSuggestions() })));
ownerBooksRouter.post("/stock/count-sessions", requirePermission("inventory.adjust"), validate(createCountSessionSchema), asyncHandler(async (req, res) => res.status(201).json(await countSessions.createCountSession(req.body, await countActor(req)))));
ownerBooksRouter.get("/stock/count-sessions/:id", requirePermission("inventory.adjust"), asyncHandler(async (req, res) => res.json(await countSessions.getCountSession(id(req), countViewer(req)))));
ownerBooksRouter.post("/stock/count-sessions/:id/ops", requirePermission("inventory.adjust"), validate(countOpsSchema), asyncHandler(async (req, res) => res.json(await countSessions.applyCountOps(id(req), req.body, countViewer(req)))));
ownerBooksRouter.patch("/stock/count-sessions/:id/lines/:variantId", requirePermission("inventory.adjust"), validate(countLineUpdateSchema), asyncHandler(async (req, res) => {
  await countSessions.updateCountLine(id(req), String(req.params.variantId), req.body);
  res.json({ ok: true });
}));
ownerBooksRouter.delete("/stock/count-sessions/:id/lines/:variantId", requirePermission("inventory.adjust"), asyncHandler(async (req, res) => {
  await countSessions.removeCountLine(id(req), String(req.params.variantId));
  res.json({ ok: true });
}));
ownerBooksRouter.post("/stock/count-sessions/:id/lines", requirePermission("inventory.adjust"), validate(countSessionAddLinesSchema), asyncHandler(async (req, res) => {
  res.json({ ok: true, ...(await countSessions.addCountLines(id(req), req.body)) });
}));
// "Add to this count": the whole shop, searched while counting (count-catalog.ts).
ownerBooksRouter.get("/stock/count-sessions/:id/catalog", requirePermission("inventory.adjust"), asyncHandler(async (req, res) => {
  res.json(await searchCountCatalog(id(req), String(req.query.q ?? "").slice(0, 120), countViewer(req)));
}));
ownerBooksRouter.post("/stock/count-sessions/:id/unknown-items", requirePermission("inventory.adjust"), validate(countSessionUnknownItemSchema), asyncHandler(async (req, res) => {
  await countSessions.addUnknownItem(id(req), req.body.note, countViewer(req));
  res.json({ ok: true });
}));
ownerBooksRouter.patch("/stock/count-sessions/:id", requirePermission("inventory.adjust"), validate(countSessionRenameSchema), asyncHandler(async (req, res) => {
  await countSessions.renameCountSession(id(req), req.body.name);
  res.json({ ok: true });
}));
ownerBooksRouter.post("/stock/count-sessions/:id/cancel", requirePermission("inventory.adjust"), asyncHandler(async (req, res) => {
  await countSessions.cancelCountSession(id(req));
  res.json({ ok: true });
}));
ownerBooksRouter.post("/stock/count-sessions/:id/finalize", requirePermission("inventory.count_finalize"), asyncHandler(async (req, res) => res.json({ lines: await finalizeCountSession(id(req), await countActor(req)) })));
ownerBooksRouter.post("/stock/count-sessions/:id/correct", requirePermission("inventory.count_finalize"), asyncHandler(async (req, res) => res.status(201).json(await countSessions.correctCountSession(id(req), await countActor(req)))));
// The overview: quantities for anyone who sees inventory; values and average costs only with costing.read.
// Expiry lots (stock page phase 6): what is left of each lot (FEFO) — nothing here moves stock.
ownerBooksRouter.get("/stock/items/:variantId/lots", requirePermission("inventory.read"), asyncHandler(async (req, res) => res.json(await stockLots.listLots(String(req.params.variantId)))));
ownerBooksRouter.post("/stock/lots", requirePermission("inventory.adjust"), validate(z.object({ variantId: z.string().min(1), quantity: z.number().int().min(1).max(1_000_000), expiresOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), receivedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), note: z.string().trim().max(200).optional() })), asyncHandler(async (req, res) => res.status(201).json(await stockLots.addLot(req.body, { adminId: req.admin!.adminId }))));
ownerBooksRouter.delete("/stock/lots/:id", requirePermission("inventory.adjust"), asyncHandler(async (req, res) => { await stockLots.deleteLot(String(req.params.id)); res.json({ ok: true }); }));
// Stock insights (phase 6): sizes that keep coming up short, supplier report cards, and a new batch split by size.
ownerBooksRouter.get("/stock/insights/shrinkage", requirePermission("inventory.read"), asyncHandler(async (_req, res) => res.json({ items: await insights.shrinkage() })));
ownerBooksRouter.get("/stock/insights/suppliers", requirePermission("inventory.read"), asyncHandler(async (_req, res) => res.json({ suppliers: await insights.supplierScorecards() })));
ownerBooksRouter.get("/stock/size-curve", requirePermission("inventory.read"), validate(z.object({ productId: z.string().min(1), pieces: z.coerce.number().int().min(1).max(10_000) }), "query"), asyncHandler(async (req, res) => { const q = req.query as unknown as { productId: string; pieces: number }; res.json(await insights.sizeCurveFor(q.productId, q.pieces)); }));
// The buy list (stock page phase 4): what to buy now, from whom, for how many days — learned from sales and suppliers.
ownerBooksRouter.get("/stock/buy-plan", requirePermission("inventory.read"), validate(z.object({ days: z.coerce.number().int().min(1).max(60).optional(), pieces: z.coerce.number().int().min(1).max(100000).optional(), supplierId: z.string().min(1).optional() }), "query"), asyncHandler(async (req, res) => {
  const q = req.query as { days?: number; pieces?: number; supplierId?: string };
  res.json(await buyPlan({ coverDays: q.days, pieces: q.pieces ?? null, supplierId: q.supplierId ?? null }, { canSeeCost: req.admin!.permissions.includes("costing.read") }));
}));
// Stock data health (stock page phase 2): stock vs its history and the costing position; the owner fixes missing history.
ownerBooksRouter.get("/stock/health", requirePermission("inventory.read"), asyncHandler(async (_req, res) => res.json(await stockDataHealth())));
ownerBooksRouter.post("/stock/health/fix-history", requirePermission("inventory.approve"), validate(z.object({ variantIds: z.array(z.string().min(1)).min(1).max(500) })), asyncHandler(async (req, res) => res.json(await fixHistoryGaps(req.body.variantIds, { adminId: req.admin!.adminId }))));
ownerBooksRouter.get("/stock", requirePermission("inventory.read"), asyncHandler(async (req, res) => res.json(await stockHub({ canSeeCost: req.admin!.permissions.includes("costing.read") }))));
// How a fill-to-order product sells past its filled bottles (inventory recovery phase 2): who may correct stock decides it.
ownerBooksRouter.put("/stock/products/:id/policy", requirePermission("inventory.adjust"), validate(stockPolicySchema), asyncHandler(async (req, res) => res.json(await setStockPolicy(id(req), req.body, await actorOf(req)))));
// How it's stocked — ready, filled to order or a material (stocking.service): the same people who set the selling rule.
// Cost & profit planning (cost-sheet.service, docs/COST_SHEET.md): costs are costing.read's; setting them is costing.adjust's.
ownerBooksRouter.get("/cost-sheets/products", requirePermission("costing.read"), asyncHandler(async (_req, res) => res.json(await costSheets.productCosts())));
ownerBooksRouter.get("/cost-sheets/products/:id", requirePermission("costing.read"), asyncHandler(async (req, res) => res.json(await costSheets.productCostSheet(id(req)))));
ownerBooksRouter.get("/cost-sheets/defaults", requirePermission("costing.read"), asyncHandler(async (_req, res) => res.json(await costSheets.costDefaults())));
ownerBooksRouter.put("/cost-sheets/:scope/:scopeId?", requirePermission("costing.adjust"), validate(costProfileSchema), asyncHandler(async (req, res) => {
  const parsed = costProfileScopeParams.safeParse({ scope: req.params.scope, scopeId: req.params.scopeId ?? "" });
  if (!parsed.success) throw new AppError(400, "Unknown level — BUSINESS, CATEGORY or PRODUCT", { code: "COST_PROFILE_SCOPE" });
  const p = parsed.data;
  res.json(await costSheets.saveCostProfile(p.scope, p.scopeId, req.body, await actorOf(req)));
}));
// Production home (production-home.service): what needs the owner, what the materials can still make, the latest fills.
ownerBooksRouter.get("/stock/production-home", requirePermission("inventory.read"), asyncHandler(async (req, res) => res.json(await productionHome({ canSeeCost: req.admin!.permissions.includes("costing.read") }))));
// A product's kit (kit.service): what one sale takes, what is left, when it runs out.
ownerBooksRouter.get("/stock/products/:id/kit", requirePermission("inventory.read"), asyncHandler(async (req, res) => res.json(await productKit(id(req), { canSeeCost: req.admin!.permissions.includes("costing.read") }))));
ownerBooksRouter.get("/stock/products/:id/stocking", requirePermission("inventory.read"), asyncHandler(async (req, res) => res.json(await getStocking(id(req)))));
ownerBooksRouter.put("/stock/products/:id/stocking", requirePermission("inventory.adjust"), validate(stockingSchema), asyncHandler(async (req, res) => res.json(await setStocking(id(req), req.body, await actorOf(req)))));
// Filled (inventory recovery phase 3): bottles filled from the recipe, as a resumable hub entry; the item's story.
ownerBooksRouter.post("/stock/fills", requirePermission("manufacturing.approve"), validate(stockFillSchema), asyncHandler(async (req, res) => {
  const r = await recordFill(req.body, await actorOf(req), idempotencyKeyOf(req));
  res.status(r.replayed ? 200 : 201).json(r);
}));
ownerBooksRouter.get("/stock/items/:id/trace", requirePermission("inventory.read"), asyncHandler(async (req, res) => res.json(await stockTrace(id(req), { canSeeCost: req.admin!.permissions.includes("costing.read") }))));
