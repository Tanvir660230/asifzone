import { parseFeatureFlags, type FeatureFlag } from "@clothing-brand/shared";
import { publicRuntimeConfig } from "@/lib/runtime-config";

/**
 * Admin feature flags (P1.10, ERP OS W3). The catalog lives in @clothing-brand/shared (feature-flags.ts) so the API and the
 * admin read one list. Two layers: the installation default (`ADMIN_FEATURES` runtime config) and the owner's choice in
 * Settings, which the API resolves and returns with the store capabilities (useNavAccess uses that). This file gives the
 * installation default, used until the store's answer arrives.
 */
export { FEATURE_FLAGS, FEATURE_GROUPS, OWNER_SWITCHABLE_FLAGS, isFeatureFlag, parseFeatureFlags, type FeatureFlag } from "@clothing-brand/shared";

/** Whether a flag is on by the installation default. Read at call time (runtime config may arrive after module load). */
export function isFeatureEnabled(flag: FeatureFlag): boolean {
  return parseFeatureFlags(publicRuntimeConfig().adminFeatures ?? "").has(flag);
}
