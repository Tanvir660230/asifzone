"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { FEATURE_FLAGS } from "@/lib/admin/features";
import { resolveNavNode } from "@/lib/admin/navigation";
import { useNavAccess } from "@/hooks/use-nav-access";
import { useCapability } from "@/hooks/use-capability";

/**
 * A page of a module the owner switched off (Settings › Admin features) can still be opened from an old link or a
 * bookmark. It says so at the top, before any save is refused (the API answers FEATURE_OFF), and shows where to turn it
 * back on — what it made is all still there.
 */
export function ModuleOffNotice() {
  const pathname = usePathname();
  const access = useNavAccess();
  const canSwitch = useCapability("settings.manage");
  const flag = pathname ? resolveNavNode(pathname)?.featureFlag : undefined;
  if (!flag || !access.ready || access.flagEnabled(flag)) return null;
  const { label } = FEATURE_FLAGS[flag];
  return (
    <Alert
      variant="warning"
      className="mb-4"
      title={`${label} is switched off for this store`}
      action={
        canSwitch ? (
          <Link href="/admin/settings?pane=operations#settings-section-features" className={buttonVariants({ variant: "outline", size: "sm" })}>
            Turn on
          </Link>
        ) : undefined
      }
    >
      {canSwitch
        ? "Nothing new can be saved here until it is turned on. Everything it made is kept."
        : "Nothing new can be saved here. Ask the owner to turn it on in Settings."}
    </Alert>
  );
}
