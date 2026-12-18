"use client";

import { useState, type ReactNode } from "react";
import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig } from "framer-motion";
import { ClientErrorListener } from "@/components/system/client-error-listener";
import { WebVitalsReporter } from "@/components/analytics/web-vitals-reporter";
import { toast } from "@/components/ui/toast";
import { getErrorMessage } from "@/lib/api-client";

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { staleTime: 30_000, retry: 1 } },
        // Safety net (central UI, 2026-12-17): in the admin, an action that fails and has no error handling of its own
        // still says so — a silent failure looks like it worked. Actions with their own onError, those awaited with
        // mutateAsync by a caller that reports, and `meta: { silent: true }` are left alone.
        mutationCache: new MutationCache({
          onError: (error, _vars, _ctx, mutation) => {
            if (mutation.options.onError || mutation.meta?.silent || mutation.meta?.reportedByCaller) return;
            if (typeof window === "undefined" || !window.location.pathname.startsWith("/admin")) return;
            toast.error(getErrorMessage(error, "That didn't save — check the connection and try again."));
          },
        }),
      }),
  );

  // reducedMotion="user": every Framer Motion animation follows the OS "reduce motion" setting (the
  // CSS side does the same in globals.css), so no component has to check it individually.
  return (
    <QueryClientProvider client={queryClient}>
      <ClientErrorListener />
      <WebVitalsReporter />
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </QueryClientProvider>
  );
}
