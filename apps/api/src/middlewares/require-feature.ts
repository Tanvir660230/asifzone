import type { NextFunction, Request, Response } from "express";
import { FEATURE_FLAGS, type FeatureFlag } from "@clothing-brand/shared";
import { AppError } from "../lib/app-error";
import { enabledFeatures } from "../modules/admin-home/store-capabilities.service";

/**
 * ERP OS W3: refuses a feature's API while the feature is switched off (installation default, then the owner's choice in
 * Settings). The menu hides it too, but the server is the one that decides. Nothing the feature made is touched.
 */
export function requireFeature(flag: FeatureFlag) {
  return (_req: Request, _res: Response, next: NextFunction) => {
    enabledFeatures()
      .then((on) => {
        if (on.has(flag)) return next();
        next(new AppError(403, `${FEATURE_FLAGS[flag].label} is switched off for this store. The owner can turn it on in Settings.`, { code: "FEATURE_OFF", feature: flag }));
      })
      .catch(next);
  };
}
