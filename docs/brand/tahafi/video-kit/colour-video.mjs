// One short 4K video per colour, cut to the nasheed beat (100 BPM, cuts on the bar):
//   front (colour name) -> held front with feature callouts -> pocket/zip close-up -> back -> Sherpa lining -> front + CTA -> end card.
// The jacket stays centred at the same place in every shot (per-shot crop from a measured centre); callout dots sit on the
// measured parts and drift with the jacket (dot -> dot2).
//   node colour-video.mjs projects/single-colours.json <key[,key]|all> [all|source|make]
// Plan: colours.<key> = { jacket: sl|fs, name, shots: {F,K,Z,B,L,E: [clip, sec, centreX, size?, top?]}, callouts: [...] }
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const KIT = path.dirname(fileURLToPath(import.meta.url));
const [planPath, only, step = 'all'] = process.argv.slice(2);
const PLAN = JSON.parse(fs.readFileSync(planPath, 'utf8'));
const S = PLAN.shared, FPS = S.fps || 25, CLIPS = S.clipDir;
const TMP = path.join(os.tmpdir(), 'tahafi-video');

// shot, seconds, zoom from -> to. K holds still (zoom 1) so the callouts stay on their parts. Z is a tighter crop.
const SHOTS = [['F', 2.4, 1.0, 1.05], ['K', 4.8, 1.0, 1.0], ['Z', 2.4, 1.0, 1.1], ['B', 2.4, 1.05, 1.0], ['L', 2.4, 1.0, 1.06], ['E', 3.6, 1.07, 1.0]];
const ZOOM = S.detail || { size: 620, top: 190 };
const TEXT = {
  sl: { jacket: 'হাতা কাটা', pockets: 'দুই পাশে *চেইন* পকেট', detail: 'চেইন আটকানো, *জিনিস পড়বে না*' },
  fs: { jacket: 'ফুল হাতা', pockets: 'দুই পাশে *পকেট*', detail: '*৩-লেয়ার* ওয়াটারপ্রুফ কাপড়' },
};

function source(key, c) {
  const args = [], parts = [];
  SHOTS.forEach(([k, d, z0, z1], i) => {
    const [clip, t, cx, sz, tp] = c.shots[k];   // optional size/top: a tighter crop that keeps a face out of frame
    const size = sz ?? (k === 'Z' ? ZOOM.size : 1080), top = tp ?? (k === 'Z' ? ZOOM.top : 0);
    const x = Math.max(0, Math.min(1920 - size, Math.round(cx - size / 2)));
    const nf = Math.round(d * FPS);
    // smooth sub-pixel zoom: perspective with corners pulled in by (1 - 1/z) * W/2, z eased over the shot
    const z = `(${z0}+(${(z1 - z0).toFixed(3)})*(0.5-0.5*cos(PI*min(1\\,in/${nf}))))`;
    const a = `(1-1/${z})*W/2`, b = `W-(1-1/${z})*W/2`;
    args.push('-ss', String(t), '-t', String(d + 0.3), '-i', `${CLIPS}/${clip}.MP4`);
    parts.push(`[${i}:v]fps=${FPS},trim=end_frame=${nf},setpts=PTS-STARTPTS,crop=${size}:${size}:${x}:${top},scale=2160:2160:flags=lanczos,setsar=1,format=yuv420p10le` +
      (z0 === z1 ? '' : `,perspective=x0='${a}':y0='${a}':x1='${b}':y1='${a}':x2='${a}':y2='${b}':x3='${b}':y3='${b}':interpolation=cubic:eval=frame`) + `[v${i}]`);
  });
  const total = SHOTS.reduce((s, x) => s + Math.round(x[1] * FPS), 0) / FPS;
  args.push('-f', 'lavfi', '-t', String(total), '-i', 'anullsrc=r=48000:cl=stereo');
  const n = SHOTS.length, out = path.join(TMP, `colour-${key}-src.mkv`);
  fs.mkdirSync(TMP, { recursive: true });
  const g = parts.join(';') + ';' + SHOTS.map((_, i) => `[v${i}]`).join('') + `concat=n=${n}:v=1:a=0[v]`;
  // near-lossless 10-bit intermediate, so the only real compression is the final encode
  const r = spawnSync('ffmpeg', ['-hide_banner', '-v', 'error', '-y', ...args, '-filter_complex', g, '-map', '[v]', '-map', `${n}:a`,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '4', '-pix_fmt', 'yuv420p10le', '-r', String(FPS), '-c:a', 'pcm_s16le', '-shortest', out], { stdio: 'inherit' });
  if (r.status) throw new Error(`source ${key} failed`);
  return out;
}

function project(key, c, src) {
  const T = TEXT[c.jacket];
  const cuts = []; let t = 0; for (const [, d] of SHOTS) { t += d; cuts.push(+t.toFixed(2)); }   // 2.4 7.2 9.6 12 14.4 18
  const end = cuts.at(-1), [k0, k1] = [cuts[0], cuts[1]];
  return {
    ...S.make,
    name: `colour-${key}`,
    source: src,
    out: path.join(S.outDir, `tahafi-${c.jacket === 'fs' ? 'full-sleeve' : 'sleeveless'}-${key.replace(/^fs-/, '')}-4k.mp4`),
    fps: FPS, start: 0, end,
    crf: S.crf ?? 12, preset: S.preset ?? 'slow',
    zoom: { punches: cuts.slice(1, -1), amount: 0.035 },          // no punch into the callout shot: the labels sit on fixed points
    leaks: [cuts[0], ...cuts.slice(2)],
    topBar: { from: cuts[0] },
    callouts: (c.callouts || []).map(o => ({ ...o, at: [k0 + o.at[0], k0 + o.at[1]] })),
    blocks: [
      { at: [0, 2.3], instant: 'all', stagger: 0.08, lines: [{ t: T.jacket, size: 40 }, { t: `*${c.name}*`, size: 84, font: 'lat', weight: 700, punch: true }] },
      { at: [k0 + 2.55, k1 - 0.1], stagger: 0.08, lines: [{ t: T.pockets, size: 54 }] },
      { at: [cuts[1] + 0.1, cuts[2] - 0.1], stagger: 0.08, lines: [{ t: T.detail, size: 50 }] },
      { at: [cuts[2] + 0.1, cuts[3] - 0.1], stagger: 0.08, lines: [{ t: 'পেছনের দিক', size: 56 }] },
      { at: [cuts[3] + 0.1, cuts[4] - 0.1], stagger: 0.08, lines: [{ t: 'ভেতরে নরম *শেরপা*', size: 56 }] },
      { at: [cuts[4] + 0.1, cuts[4] + 1.75], stagger: 0.08, lines: [{ t: '*১ টাকাও*', size: 92 }, { t: 'অগ্রিম লাগবে _না_', size: 52 }] },
      { at: [cuts[4] + 1.85, end - 0.05], stagger: 0.08, cta: true, ctaAt: cuts[4] + 2.0, lines: [{ t: '*চেক করে* তারপর নিন', size: 54 }] },
    ],
  };
}

const keys = only && only !== 'all' ? only.split(',') : Object.keys(PLAN.colours);
for (const key of keys) {
  const c = PLAN.colours[key];
  const cfgFile = path.join(KIT, 'projects', '_colour', `${key}.json`);
  fs.mkdirSync(path.dirname(cfgFile), { recursive: true });
  let src = path.join(TMP, `colour-${key}-src.mkv`);
  if (step === 'all' || step === 'source') src = source(key, c);
  fs.writeFileSync(cfgFile, JSON.stringify(project(key, c, src), null, 1));
  if (step === 'all' || step === 'make') {
    const r = spawnSync('node', [path.join(KIT, 'make.mjs'), cfgFile, 'all'], { stdio: 'inherit', cwd: KIT });
    if (r.status) throw new Error(`make ${key} failed`);
  }
  console.log('done', key);
}
