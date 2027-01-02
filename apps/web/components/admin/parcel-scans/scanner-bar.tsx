"use client";

import { AudioLines, CloudOff, Volume2, VolumeX } from "lucide-react";
import type { ParcelScanKind } from "@clothing-brand/shared";
import { cn } from "@/lib/utils";
import { UiText } from "@/components/ui/ui-text";

/**
 * The scanner's status strip, the same in both modes: whether the scanner can type into the scan box right now, the last
 * code read, and the sound / optional voice switches. The mode (Dispatch scan / Returns in) is the page, chosen in the
 * Orders tabs above — a second switch here made three rows of navigation on a phone.
 */
export function ScannerBar({
  ready,
  online,
  lastCode,
  sound,
  onSound,
  voice,
  voiceSupported,
  onVoice,
}: {
  mode: ParcelScanKind;
  ready: boolean;
  online: boolean;
  lastCode: string | null;
  sound: boolean;
  onSound: (on: boolean) => void;
  voice?: boolean;
  voiceSupported?: boolean;
  onVoice?: (on: boolean) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2" data-testid="scanner-bar">
      {/* One line that never wraps: pressing any button takes focus off the scan box, which changes these words — a second
          line would push the button out from under the pointer and lose the press. */}
      <div className="flex min-w-0 items-center gap-x-3 max-sm:basis-full">
      <span
        className={cn("flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs font-medium", !online ? "text-info-fg" : ready ? "text-success-fg" : "text-warning-fg")}
        data-testid="scanner-ready"
        data-ready={ready && online ? "true" : "false"}
      >
        {!online ? (
          <>
            <CloudOff size={13} aria-hidden="true" /> <UiText>Offline</UiText>
          </>
        ) : (
          <>
            <span className={cn("h-2 w-2 rounded-full", ready ? "bg-success-solid" : "bg-warning-solid")} aria-hidden="true" />
            <UiText>{ready ? "Scanner ready" : "Tap the scan box to scan"}</UiText>
          </>
        )}
      </span>

      {lastCode && (
        <span className="min-w-0 max-w-full truncate text-xs text-fg-muted" title={lastCode}>
          <UiText>Last:</UiText> <span className="font-mono text-fg">{lastCode.length > 40 ? `${lastCode.slice(0, 40)}…` : lastCode}</span>
        </span>
      )}
      </div>

      <div className="ml-auto flex items-center gap-1.5">
        {voiceSupported && onVoice && (
          <button
            type="button"
            onClick={() => onVoice(!voice)}
            aria-pressed={Boolean(voice)}
            className={cn(
              "flex min-h-[40px] items-center gap-1.5 rounded-full px-3 text-xs font-medium ring-1 transition-colors",
              voice ? "bg-accent/10 text-fg ring-accent" : "text-fg-muted ring-line-subtle hover:text-fg",
            )}
            data-testid="scanner-voice"
          >
            <AudioLines size={15} aria-hidden="true" />
            <UiText>{voice ? "Voice on" : "Voice off"}</UiText>
          </button>
        )}
        <button
          type="button"
          onClick={() => onSound(!sound)}
          aria-pressed={sound}
          className="flex min-h-[40px] items-center gap-1.5 rounded-full px-3 text-xs font-medium text-fg-muted ring-1 ring-line-subtle hover:text-fg"
          data-testid="scanner-sound"
        >
          {sound ? <Volume2 size={15} aria-hidden="true" /> : <VolumeX size={15} aria-hidden="true" />}
          <UiText>{sound ? "Sound on" : "Sound off"}</UiText>
        </button>
      </div>
    </div>
  );
}
