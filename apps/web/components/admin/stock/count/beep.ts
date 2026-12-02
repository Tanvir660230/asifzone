/** A short beep for a scan: high when it counted, low when the code wasn't found. Silent where audio isn't allowed. */
let ctx: AudioContext | null = null;
export function beep(ok: boolean): void {
  try {
    ctx ??= new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = ok ? 1320 : 330;
    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + (ok ? 0.09 : 0.22));
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (ok ? 0.1 : 0.24));
    navigator.vibrate?.(ok ? 15 : [40, 40, 40]);
  } catch {
    /* no audio */
  }
}
