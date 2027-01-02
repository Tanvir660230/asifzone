"use client";

import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BellRing, Phone, PhoneOff, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { getErrorMessage } from "@/lib/api-client";
import { callPresenceKey, getCallPresence, testCallPush } from "@/lib/api/phone-calls";
import { callPushSupport, currentCallPush, disableCallPush, enableCallPush, type CallPushSupport } from "@/lib/admin/call-push";
import { useCapabilities } from "@/hooks/use-capability";
import { cn } from "@/lib/utils";
import { CallFinder } from "./call-finder";
import { useSoftphone, type LineStatus } from "./softphone-provider";
import { FRAME_QUERY } from "@/lib/admin/load-failures";
import { UiText, useUiWords } from "@/components/ui/ui-text";

function statusOf(line: LineStatus): { label: string; tone: "ok" | "off" | "wait" | "bad" } {
  if (!line.available) return { label: "Calls off", tone: "off" };
  switch (line.state) {
    case "ready":
      return { label: "Ready for calls", tone: "ok" };
    case "connecting":
      return { label: "Connecting…", tone: "wait" };
    case "error":
      return { label: "Not connected", tone: "bad" };
    default:
      return { label: "Connecting…", tone: "wait" };
  }
}

const DOT = { ok: "bg-success-600", off: "bg-line-strong", wait: "bg-warning-solid", bad: "bg-danger-600" } as const;

const SUPPORT_HINT: Record<Exclude<CallPushSupport, "ready">, string> = {
  "needs-home-screen": "On iPhone and iPad: open this site in Safari, tap Share › Add to Home Screen, open the admin from the Home Screen, then turn this on there.",
  blocked: "Notifications are blocked for this site. Allow them in the browser or phone settings, then turn this on.",
  unsupported: "This browser can't show call notifications. Use Chrome, Edge or Safari, or the admin added to the Home Screen.",
};

/**
 * The toolbar's Phone menu (2026-12-09): who to call (your last calls, or anyone found by name or number), calls on/off, call notifications for this phone or
 * computer, who on the team takes calls right now, and whether the server is listening on the line. Shown once the
 * store has an IP Call BD line.
 */
export function PhoneMenu({ className }: { className?: string }) {
  const say = useUiWords();
  const softphone = useSoftphone();
  const { can, ready } = useCapabilities();
  const mayCall = ready && can("orders.view");
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const configured = useQuery({
    queryKey: ["phone-line-configured"],
    queryFn: () => softphone!.resolveLine().then((l) => l.configured),
    enabled: Boolean(softphone) && mayCall,
    staleTime: 5 * 60_000,
    retry: false,
    meta: FRAME_QUERY,
  });
  const presence = useQuery({ queryKey: callPresenceKey, queryFn: getCallPresence, enabled: open && mayCall, staleTime: 30_000, meta: FRAME_QUERY });

  const [support, setSupport] = useState<CallPushSupport>("unsupported");
  const [pushOn, setPushOn] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setSupport(callPushSupport());
    void currentCallPush().then((s) => setPushOn(Boolean(s)));
  }, [open]);

  if (!softphone || !configured.data) return null;
  const { line } = softphone;
  const status = statusOf(line);

  const togglePush = async (next: boolean) => {
    setPushBusy(true);
    try {
      if (next) {
        await enableCallPush();
        setPushOn(true);
        toast.success("This device will show calls even with the admin closed.");
      } else {
        await disableCallPush();
        setPushOn(false);
        toast.success("This device won't get call notifications.");
      }
      void presence.refetch();
    } catch (err) {
      toast.error(getErrorMessage(err, "Couldn't change call notifications."));
    } finally {
      setSupport(callPushSupport());
      setPushBusy(false);
    }
  };

  const sendTest = () => {
    testCallPush()
      .then((r) => toast.success(`Sent to ${r.devices} device${r.devices === 1 ? "" : "s"}. It should appear in a few seconds.`))
      .catch((err) => toast.error(getErrorMessage(err, "Couldn't send a test.")));
  };

  const team = presence.data?.team ?? [];
  const watch = presence.data?.line;

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={`${say("Phone")}: ${say(status.label)}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={`${say("Phone")} · ${say(status.label)}`}
        data-testid="phone-menu"
        className={cn("relative flex h-10 w-10 items-center justify-center rounded-full text-fg transition-colors duration-fast ease-smooth hover:bg-accent/[0.06] hover:text-fg", className)}
      >
        {line.available ? <Phone size={18} strokeWidth={1.9} /> : <PhoneOff size={18} strokeWidth={1.9} />}
        <span aria-hidden="true" className={cn("absolute bottom-2 right-2 h-2.5 w-2.5 rounded-full ring-2 ring-surface", DOT[status.tone], status.tone === "wait" && "motion-safe:animate-pulse")} />
      </button>
      <Popover open={open} onClose={() => setOpen(false)} anchorRef={buttonRef} align="end" aria-label={say("Phone")} sheetOnPhone className="w-[min(92vw,22rem)]">
        <div className="space-y-4 p-4 text-sm" data-testid="phone-menu-panel">
          <div className="flex items-center gap-2.5">
            <span className={cn("h-2.5 w-2.5 shrink-0 rounded-full", DOT[status.tone])} aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-fg"><UiText>{status.label}</UiText></p>
              {line.available && line.state === "error" && line.error && <p className="text-xs text-fg-muted">{line.error}</p>}
            </div>
            {line.available && line.state === "error" && (
              <Button variant="ghost" size="sm" onClick={line.reconnect}>
                <RefreshCw size={14} aria-hidden="true" /> Retry
              </Button>
            )}
          </div>

          <CallFinder
            recentCount={3}
            busy={softphone.busy}
            onCall={(number, options) => {
              setOpen(false);
              softphone.call(number, options);
            }}
          />

          <label className="flex items-start gap-3 border-t border-line-subtle pt-3">
            <span className="min-w-0 flex-1">
              <span className="block font-medium text-fg"><UiText>Take incoming calls</UiText></span>
              <span className="block text-xs text-fg-muted">
                <UiText>{line.available ? "Customers ringing the store ring here." : "Off: calls ring for the rest of the team. You can still call out."}</UiText>
              </span>
            </span>
            <Switch checked={line.available} onChange={line.setAvailable} aria-label={say("Take incoming calls")} />
          </label>

          <div className="border-t border-line-subtle pt-3">
            <div className="flex items-start gap-3">
              <span className="min-w-0 flex-1">
                <span className="block font-medium text-fg"><UiText>Notify this device when the admin is closed</UiText></span>
                <span className="block text-xs text-fg-muted">
                  <UiText>{support === "ready"
                    ? pushOn
                      ? "A customer ringing shows here as a notification. Tap it to see who it was and call back."
                      : "Phones can't ring a closed web app. This shows the call as a notification instead."
                    : SUPPORT_HINT[support]}</UiText>
                </span>
              </span>
              <Switch checked={pushOn} onChange={(v) => void togglePush(v)} disabled={pushBusy || (support !== "ready" && !pushOn)} aria-label={say("Notify this device when the admin is closed")} />
            </div>
            {pushOn && (
              <button type="button" onClick={sendTest} className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline">
                <BellRing size={12} aria-hidden="true" /> <UiText>Send a test</UiText>
              </button>
            )}
          </div>

          {team.length > 0 && (
            <div className="border-t border-line-subtle pt-3">
              <p className="mb-1.5 text-xs font-medium text-fg-subtle"><UiText>Team</UiText></p>
              <ul className="space-y-1">
                {team.map((t) => (
                  <li key={t.adminId} className="flex items-center gap-2">
                    <span className={cn("h-2 w-2 shrink-0 rounded-full", !t.available ? "bg-line-strong" : t.online ? "bg-success-600" : "bg-accent/[0.15] ring-1 ring-inset ring-ink-400")} aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate text-fg">{t.name}</span>
                    <span className="shrink-0 text-xs text-fg-muted">
                      <UiText>{!t.available ? "Calls off" : t.online ? "Taking calls" : t.devices > 0 ? "Notified on phone" : "Not online"}</UiText>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {watch && (
            <p className="border-t border-line-subtle pt-3 text-xs text-fg-muted" data-testid="line-watch">
              <UiText>{watch.state === "watching"
                ? "The server is listening on the store line: every ring is logged, even with nobody in the admin."
                : watch.state === "connecting"
                  ? "The server is joining the store line…"
                  : watch.state === "off"
                    ? watch.detail ?? "The server isn't listening on the line."
                    : `${say("The server can't listen on the line:")} ${watch.detail ?? say("unknown problem")}`}</UiText>
            </p>
          )}
        </div>
      </Popover>
    </>
  );
}
