import type { NextFunction, Request, Response } from "express";
import { FEATURE_FLAGS, type FeatureFlag } from "@clothing-brand/shared";
import { AppError } from "../lib/app-error";
import { enabledFeatures } from "../modules/admin-home/store-capabilities.service";

/**
 * Owner-switchable admin modules (Settings › Admin features). A module switched off is hidden from the menu, and the
 * server refuses new changes to it here. Reads stay open, because other screens show what the module made (an order
 * page shows its coupon, Goods receipts links its purchase order). The website's own calls (apply a coupon, price a
 * bundle) are never refused, so codes and offers already made keep working. Nothing is deleted.
 */
export const FEATURE_WRITE_GATES: ReadonlyArray<{ flag: FeatureFlag; prefix: string; except?: readonly string[] }> = [
  { flag: "coupons", prefix: "/api/coupons", except: ["/validate", "/best"] },
  { flag: "flash-sales", prefix: "/api/flash-sales" },
  { flag: "bundles", prefix: "/api/bundles", except: ["/preview"] },
  { flag: "banners", prefix: "/api/banners" },
  { flag: "sms-campaigns", prefix: "/api/campaigns" },
  { flag: "purchase-orders", prefix: "/api/v1/purchasing/purchase-orders" },
  { flag: "purchase-orders", prefix: "/api/v1/purchasing/returns" },
  { flag: "purchase-orders", prefix: "/api/v1/finance/landed-costs" },
  { flag: "fixed-assets", prefix: "/api/v1/finance/fixed-assets" },
  { flag: "budgets", prefix: "/api/v1/finance/budgets" },
  { flag: "loans", prefix: "/api/v1/finance/loans" },
  { flag: "payroll", prefix: "/api/v1/finance/payroll" },
];

const READS = new Set(["GET", "HEAD", "OPTIONS"]);

/** The switchable module a request changes, if any. Pure, so tests can check the table without a server. */
export function gatedFlagFor(method: string, path: string): FeatureFlag | null {
  if (READS.has(method.toUpperCase())) return null;
  for (const gate of FEATURE_WRITE_GATES) {
    if (path !== gate.prefix && !path.startsWith(`${gate.prefix}/`)) continue;
    const rest = path.slice(gate.prefix.length);
    if (gate.except?.some((e) => rest === e || rest.startsWith(`${e}/`))) return null;
    return gate.flag;
  }
  return null;
}

export function featureWriteGate(req: Request, _res: Response, next: NextFunction) {
  const flag = gatedFlagFor(req.method, req.path);
  if (!flag) return next();
  enabledFeatures()
    .then((on) => {
      if (on.has(flag)) return next();
      next(
        new AppError(403, `${FEATURE_FLAGS[flag].label} is switched off for this store. The owner can turn it on in Settings › Admin features.`, {
          code: "FEATURE_OFF",
          feature: flag,
        }),
      );
    })
    .catch(next);
}
