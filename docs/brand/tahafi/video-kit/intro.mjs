// First-message video: "Sleeveless or Full Sleeve?" side-by-side comparison, then every colour of both, then the question.
// Builds a 2160 composite (dark brand background + rounded video panels / colour tiles) and hands it to make.mjs
// (music, grade, beat punches, text overlay, end card).
//   node intro.mjs projects/intro-compare.json [all|source|make]
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const KIT = path.dirname(fileURLToPath(import.meta.url));
const [cfgPath, step = 'all'] = process.argv.slice(2);
const P = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
const FPS = P.fps || 25, W = 2160, TMP = path.join(os.tmpdir(), 'tahafi-video'), CLIPS = P.clipDir;
fs.mkdirSync(TMP, { recursive: true });
const ff = (a) => { const r = spawnSync('ffmpeg', ['-hide_banner', '-v', 'error', '-y', ...a], { stdio: 'inherit' }); if (r.status) throw new Error('ffmpeg failed'); };

function roundMask(w, h, r) {   // white rounded rectangle, antialiased
  const f = path.join(TMP, `round-${w}x${h}-${r}.png`);
  if (!fs.existsSync(f)) ff(['-f', 'lavfi', '-i', `color=c=black:s=${w}x${h}`, '-vf',
    `format=gray,geq=lum='255*lte(pow(max(max(${r}-X\\,X-(W-${r + 1}))\\,0)\\,2)+pow(max(max(${r}-Y\\,Y-(H-${r + 1}))\\,0)\\,2)\\,${r * r})',gblur=sigma=1`, '-frames:v', '1', f]);
  return f;
}
function background() {   // deep olive-ink, lighter in the middle, soft vignette (static PNG, cheap to loop)
  const f = path.join(TMP, 'intro-bg.png');
  if (!fs.existsSync(f)) ff(['-f', 'lavfi', '-i', `color=c=black:s=${W}x${W}`, '-vf',
    `format=rgb24,geq=r='18+16*exp(-((X-1080)^2+(Y-900)^2)/1500000)':g='21+18*exp(-((X-1080)^2+(Y-900)^2)/1500000)':b='15+10*exp(-((X-1080)^2+(Y-900)^2)/1500000)',noise=alls=3:allf=t,gblur=sigma=1.2`, '-frames:v', '1', f]);
  return f;
}

function source() {
  const T = P.end, items = P.panels;   // {clip, t, cx, at:[start,end], rect:[x,y,w,h?] (2160 px), fade?}
  const args = ['-loop', '1', '-framerate', String(FPS), '-t', String(T), '-i', background()];
  const masks = {}; const parts = [`[0:v]format=yuva420p,trim=duration=${T}[bg0]`];
  let last = 'bg0', n = 1;
  for (const [i, it] of items.entries()) {
    const w = it.rect[2], h = it.rect[3] ?? w, r = it.r ?? Math.round(w * 0.045), dur = it.at[1] - it.at[0];
    args.push('-ss', String(it.t), '-t', String(dur + 0.3), '-i', `${CLIPS}/${it.clip}.MP4`); const vi = n++;
    const mk = `${w}x${h}-${r}`; if (!(mk in masks)) { args.push('-loop', '1', '-framerate', String(FPS), '-i', roundMask(w, h, r)); masks[mk] = n++; }
    const ch = it.crop || 1080, cw = Math.round(ch * w / h / 2) * 2, x = Math.max(0, Math.min(1920 - cw, Math.round(it.cx - cw / 2))), y = it.top ?? 0;   // panel aspect from the full-height frame
    const nf = Math.round(dur * FPS);
    parts.push(`[${vi}:v]fps=${FPS},trim=end_frame=${nf},setpts=PTS-STARTPTS,crop=${cw}:${ch}:${x}:${y},scale=${w}:${h}:flags=lanczos,setsar=1,format=yuva420p[c${i}]`,
      `[${masks[mk]}:v]format=gray,trim=end_frame=${nf},setpts=PTS-STARTPTS[m${i}]`,
      `[c${i}][m${i}]alphamerge${it.fade ? `,fade=in:st=0:d=${it.fade}:alpha=1` : ''},setpts=PTS-STARTPTS+${it.at[0]}/TB[p${i}]`,
      `[${last}][p${i}]overlay=${it.rect[0]}:${it.rect[1]}:eof_action=pass:enable='between(t\\,${it.at[0]}\\,${it.at[1] - 0.001})'[o${i}]`);
    last = `o${i}`;
  }
  args.push('-f', 'lavfi', '-t', String(T), '-i', 'anullsrc=r=48000:cl=stereo');
  const out = path.join(TMP, 'intro-compare-src.mkv');
  ff([...args, '-filter_complex', parts.join(';') + `;[${last}]format=yuv420p10le[v]`, '-map', '[v]', '-map', `${n}:a`, '-t', String(T),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '4', '-pix_fmt', 'yuv420p10le', '-r', String(FPS), '-c:a', 'pcm_s16le', out]);
  return out;
}

const src = path.join(TMP, 'intro-compare-src.mkv');
if (step === 'all' || step === 'source') source();
const cfg = { ...P.make, name: 'intro-compare', source: src, fps: FPS, start: 0, end: P.end, labels: P.labels, frames: P.frames, blocks: P.blocks, zoom: P.zoom, leaks: P.leaks, topBar: { from: 999 } };
const cfgFile = path.join(KIT, 'projects', '_colour', 'intro-compare.json');
fs.mkdirSync(path.dirname(cfgFile), { recursive: true });
fs.writeFileSync(cfgFile, JSON.stringify(cfg, null, 1));
if (step === 'all' || step === 'make') { const r = spawnSync('node', [path.join(KIT, 'make.mjs'), cfgFile, 'all'], { stdio: 'inherit', cwd: KIT }); if (r.status) process.exit(r.status); }
console.log('done intro', cfgFile);
