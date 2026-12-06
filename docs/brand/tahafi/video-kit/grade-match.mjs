// Fit a colour grade from a reference frame (e.g. the owner's iPhone edit of one frame) to our ungraded frame.
// Per-channel histogram (CDF) matching on a region free of overlays -> R/G/B curves -> ffmpeg `curves` filter string.
// usage: node grade-match.mjs <ours.png> <theirs.jpg|png> [x0 y0 x1 y1 as fractions, default .15 .12 .85 .58]
// prints the filter and writes grade.txt next to this script.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const KIT = path.dirname(fileURLToPath(import.meta.url));
const [a, b, ...box] = process.argv.slice(2);
const [x0, y0, x1, y1] = box.length === 4 ? box.map(Number) : [0.15, 0.12, 0.85, 0.58];
const S = 600;   // both frames resampled to S x S (the reference may be a slightly cropped screenshot)
const raw = (f) => execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-vf', `scale=${S}:${S}:flags=area,format=rgb24`, '-f', 'rawvideo', '-'], { maxBuffer: 1 << 26 });
const A = raw(a), B = raw(b);
const hist = (buf) => { const h = [0, 1, 2].map(() => new Float64Array(256));
  for (let y = Math.floor(y0 * S); y < Math.floor(y1 * S); y++) for (let x = Math.floor(x0 * S); x < Math.floor(x1 * S); x++) { const i = (y * S + x) * 3; h[0][buf[i]]++; h[1][buf[i + 1]]++; h[2][buf[i + 2]]++; }
  return h.map(c => { let s = 0; const t = c.reduce((p, q) => p + q, 0); return c.map(v => (s += v) / t); }); };
const ha = hist(A), hb = hist(B);
const luts = [0, 1, 2].map(ch => { const lut = new Float64Array(256); let j = 0;
  for (let v = 0; v < 256; v++) { while (j < 255 && hb[ch][j] < ha[ch][v]) j++; lut[v] = j; }
  // smooth and keep monotonic
  const sm = lut.map((_, v) => { let s = 0, n = 0; for (let k = -6; k <= 6; k++) { const u = v + k; if (u >= 0 && u < 256) { s += lut[u]; n++; } } return s / n; });
  // outside the range the region actually contains, extend linearly to (0,0) and (255,255) so other shots don't clip
  let lo = 0, hi = 255; while (lo < 255 && ha[ch][lo] < 0.005) lo++; while (hi > 0 && ha[ch][hi] > 0.995) hi--;
  for (let v = 0; v < lo; v++) sm[v] = sm[lo] * v / Math.max(1, lo);
  for (let v = hi + 1; v < 256; v++) sm[v] = sm[hi] + (255 - sm[hi]) * (v - hi) / Math.max(1, 255 - hi);
  for (let v = 1; v < 256; v++) if (sm[v] < sm[v - 1]) sm[v] = sm[v - 1];
  return sm; });
const pts = [0, 16, 32, 48, 64, 96, 128, 160, 192, 224, 240, 255];
const curve = (lut) => pts.map(v => `${(v / 255).toFixed(3)}/${Math.min(1, Math.max(0, lut[v] / 255)).toFixed(3)}`).join(' ');
const filter = `curves=r='${curve(luts[0])}':g='${curve(luts[1])}':b='${curve(luts[2])}'`;
fs.writeFileSync(path.join(KIT, 'grade.txt'), filter + '\n');
console.log(filter);
