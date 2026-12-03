/** Live call health from WebRTC stats: a weak connection (lost packets or a slow round trip) and a silent microphone. */
export interface CallQuality {
  weakNetwork: boolean;
  micSilent: boolean;
}

const INTERVAL_MS = 2000;
const LOSS_LIMIT = 0.05;
const RTT_LIMIT_S = 0.4;
/** Seconds of no microphone input before warning. */
const SILENT_AFTER_S = 6;

/** Polls `pc` and reports only when the quality changes. Returns the stop function. */
export function watchCallQuality(pc: RTCPeerConnection, onChange: (q: CallQuality) => void): () => void {
  let last: CallQuality = { weakNetwork: false, micSilent: false };
  let silentFor = 0;
  // Two bad readings in a row (4 s) before warning: one late packet burst is not a weak line.
  let badTicks = 0;
  let prev = { lost: 0, received: 0 };
  const tick = async () => {
    try {
      const stats = await pc.getStats();
      let rtt = 0;
      let lost = prev.lost;
      let received = prev.received;
      let level: number | null = null;
      let micOn = true;
      stats.forEach((s: Record<string, unknown>) => {
        if (s.type === "remote-inbound-rtp" && typeof s.roundTripTime === "number") rtt = Math.max(rtt, s.roundTripTime);
        if (s.type === "inbound-rtp" && s.kind === "audio") {
          lost = Number(s.packetsLost ?? 0);
          received = Number(s.packetsReceived ?? 0);
        }
        if (s.type === "media-source" && s.kind === "audio" && typeof s.audioLevel === "number") level = s.audioLevel;
      });
      pc.getSenders().forEach((sender) => {
        if (sender.track?.kind === "audio" && !sender.track.enabled) micOn = false;
      });
      const dLost = lost - prev.lost;
      const dTotal = dLost + (received - prev.received);
      prev = { lost, received };
      const lossRate = dTotal > 0 ? dLost / dTotal : 0;
      silentFor = micOn && level !== null && level < 0.001 ? silentFor + INTERVAL_MS / 1000 : 0;
      badTicks = lossRate > LOSS_LIMIT || rtt > RTT_LIMIT_S ? badTicks + 1 : 0;
      const next: CallQuality = { weakNetwork: badTicks >= 2, micSilent: silentFor >= SILENT_AFTER_S };
      if (next.weakNetwork !== last.weakNetwork || next.micSilent !== last.micSilent) {
        last = next;
        onChange(next);
      }
    } catch {
      /* the connection closed between ticks */
    }
  };
  const id = setInterval(() => void tick(), INTERVAL_MS);
  return () => clearInterval(id);
}
