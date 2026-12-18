"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { PrintPrefs, PrintPrefsSource, PrintPrefsView, PrintSurface } from "@clothing-brand/shared";
import { toast } from "@/components/ui/toast";
import { useCapability } from "@/hooks/use-capability";
import * as adminHomeApi from "@/lib/api/admin-home";
import { getErrorMessage } from "@/lib/api-client";
import { createDebouncedSaver, getPrintDeviceKey, resolveInitialPrefs } from "@/lib/print-prefs";
import { printPreferenceKeys } from "@/lib/query-keys";

interface Options<S extends PrintSurface> {
  /** Settings this browser kept before they moved to the account (read once, then adopted and cleared). */
  legacy?: () => Partial<PrintPrefs<S>>;
  clearLegacy?: () => void;
}

/**
 * A print page's settings, kept on the server per admin and device (docs/superpowers/plans/2026-12-11-print-settings-sync.md).
 * `initial` is set once, when the stored settings are known (or couldn't be read — printing never waits on the server);
 * after that the page owns its settings and reports changes with `save` (sent once the clicking stops) and prints with
 * `markUsed` (adds the setup to the last-3 list). A failed save only means the setting isn't remembered this time.
 */
export function usePrintPreferences<S extends PrintSurface>(surface: S, options: Options<S> = {}) {
  const queryClient = useQueryClient();
  const [device, setDevice] = useState<string | null>(null);
  useEffect(() => setDevice(getPrintDeviceKey()), []);

  const key = printPreferenceKeys.surface(surface, device ?? "");
  const query = useQuery({
    queryKey: key,
    queryFn: () => adminHomeApi.getPrintPreferences(surface, device ?? ""),
    enabled: device !== null,
    staleTime: Infinity,
    retry: 1,
  });

  const [initial, setInitial] = useState<{ prefs: PrintPrefs<S>; source: PrintPrefsSource } | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const saver = useMemo(
    () =>
      createDebouncedSaver<PrintPrefs<S>>((prefs) => {
        const d = getPrintDeviceKey();
        if (!d) return;
        adminHomeApi
          .savePrintPreferences(surface, d, prefs)
          .then((view) => queryClient.setQueryData(printPreferenceKeys.surface(surface, d), view))
          .catch(() => {
            /* not remembered this time; the page keeps the setting for this visit */
          });
      }),
    [surface, queryClient],
  );
  useEffect(() => () => saver.flush(), [saver]);

  const settled = device !== null && (query.isSuccess || query.isError);
  useEffect(() => {
    if (!settled || initial) return;
    let legacy: Partial<PrintPrefs<S>> = {};
    try {
      legacy = optionsRef.current.legacy?.() ?? {};
    } catch {
      legacy = {};
    }
    const resolved = resolveInitialPrefs<S>(query.data as PrintPrefsView<S> | undefined, legacy);
    setInitial({ prefs: resolved.prefs, source: resolved.source });
    if (resolved.adoptLegacy) {
      saver.push(resolved.prefs);
      saver.flush();
      optionsRef.current.clearLegacy?.();
    }
  }, [settled, initial, query.data, saver]);

  const canMakeShopDefault = useCapability("settings.manage");
  const view = query.data as PrintPrefsView<S> | undefined;

  return {
    /** True once `initial` is known. */
    ready: initial !== null,
    initial,
    recent: view?.recent ?? [],
    storeDefault: view?.storeDefault ?? null,
    canMakeShopDefault,
    save(prefs: PrintPrefs<S>) {
      saver.push(prefs);
    },
    markUsed(prefs: PrintPrefs<S>) {
      saver.push(prefs);
      saver.flush();
      adminHomeApi
        .markPrintPreferencesUsed(surface, prefs)
        .then((next) => queryClient.setQueryData<PrintPrefsView<S>>(key, (cur) => (cur ? { ...cur, recent: next.recent } : next)))
        .catch(() => {
          /* the print matters more than the list */
        });
    },
    async makeShopDefault(prefs: PrintPrefs<S>) {
      try {
        const { storeDefault } = await adminHomeApi.setStorePrintDefault(surface, prefs);
        queryClient.setQueryData<PrintPrefsView<S>>(key, (cur) => (cur ? { ...cur, storeDefault } : cur));
        toast.success("Saved as the shop default — new devices and staff start with it");
      } catch (err) {
        toast.error(getErrorMessage(err, "Couldn't save the shop default"));
      }
    },
  };
}
