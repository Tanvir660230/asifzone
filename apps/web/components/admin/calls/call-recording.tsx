"use client";

import { useState } from "react";
import { Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api-client";
import { publicApiUrl } from "@/lib/runtime-config";
import { UiText } from "@/components/ui/ui-text";

/**
 * A call's recording from IP Call BD, played through the API (the signed link never reaches the browser). Nothing loads
 * until "Play" is pressed, so a long list stays light. The admin's access cookie is short-lived: a refused first load
 * refreshes the session once and tries again.
 */
export function CallRecording({ callId, className }: { callId: string; className?: string }) {
  const [state, setState] = useState<"idle" | "open" | "retrying" | "failed">("idle");
  const [attempt, setAttempt] = useState(0);

  if (state === "idle") {
    return (
      <Button variant="outline" size="sm" className={className} onClick={() => setState("open")} data-testid="call-recording-play">
        <Play size={13} aria-hidden="true" />
        Play recording
      </Button>
    );
  }
  if (state === "failed") {
    return (
      <p className="text-xs text-fg-muted" role="status">
        Couldn&apos;t play the recording. IP Call BD keeps recordings for 90 days.{" "}
        <button type="button" className="font-medium text-fg underline-offset-2 hover:underline" onClick={() => { setAttempt((a) => a + 1); setState("open"); }}>
          <UiText>Try again</UiText>
        </button>
      </p>
    );
  }
  return (
    <audio
      key={attempt}
      className={className ?? "h-9 w-full max-w-sm"}
      src={`${publicApiUrl()}/api/phone-calls/${encodeURIComponent(callId)}/recording`}
      crossOrigin="use-credentials"
      controls
      autoPlay
      preload="auto"
      aria-label="Call recording"
      data-testid="call-recording-audio"
      onError={() => {
        if (state === "retrying") return setState("failed");
        setState("retrying");
        // Any signed-in request refreshes an expired session; then load it again.
        apiFetch("/api/auth/me")
          .catch(() => undefined)
          .finally(() => setAttempt((a) => a + 1));
      }}
      onPlaying={() => setState("open")}
    />
  );
}
