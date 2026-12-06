// Second stage of grade matching: after the tone curves (grade-match.mjs), fit a 3x3 colour matrix + offset by
// least squares on pixel-aligned frames, so hue/saturation moves (e.g. teal -> royal blue) are reproduced too.
// The reference may be a screenshot that is a little shorter (cropped); the vertical offset is searched.
// usage: node grade-matrix.mjs <ours_after_curves.png> <theirs.jpg>  -> prints colorchannelmixer=...
import { execFileSync } from 'node:child_process';
const [a, b] = process.argv.slice(2);
const W = 540;
const probe = (f) => execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', f]).toString().trim().split(',').map(Number);
const [bw, bh] = probe(b); const BH = Math.round(W * bh / bw);
const raw = (f, w, h) => execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-vf', `scale=${w}:${h}:flags=area,format=rgb24`, '-f', 'rawvideo', '-'], { maxBuffer: 1 << 26 });
const A = raw(a, W, W), B = raw(b, W, BH);
const gray = (buf, x, y) => { const i = (y * W + x) * 3; return buf[i] * 0.3 + buf[i + 1] * 0.59 + buf[i + 2] * 0.11; };
// search vertical offset dy so that B row y matches A row y+dy (gradient correlation)
let best = [1e18, 0];
for (let dy = 0; dy <= W - BH; dy++) { let e = 0;
  for (let y = 60; y < BH - 60; y += 3) for (let x = 60; x < W - 60; x += 3) {
    const ga = gray(A, x + 1, y + dy) - gray(A, x - 1, y + dy), gb = gray(B, x + 1, y) - gray(B, x - 1, y); e += (ga - gb) ** 2; }
  if (e < best[0]) best = [e, dy]; }
const dy = best[1];
// regression on the overlay-free region (x 15-85 %, y 12-58 % of the frame)
const X = [], Y = [];
for (let y = Math.floor(0.12 * W); y < Math.floor(0.58 * W) && y - dy < BH; y += 2) for (let x = Math.floor(0.15 * W); x < Math.floor(0.85 * W); x += 2) {
  const ia = (y * W + x) * 3, ib = ((y - dy) * W + x) * 3; if (y - dy < 0) continue;
  X.push([A[ia] / 255, A[ia + 1] / 255, A[ia + 2] / 255, 1]); Y.push([B[ib] / 255, B[ib + 1] / 255, B[ib + 2] / 255]); }
const solve = (M, v) => { const n = v.length; const m = M.map((r, i) => [...r, v[i]]);
  for (let c = 0; c < n; c++) { let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r; [m[c], m[p]] = [m[p], m[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const f = m[r][c] / m[c][c]; for (let k = c; k <= n; k++) m[r][k] -= f * m[c][k]; } }
  return m.map((r, i) => r[n] / r[i]); };
const XtX = [0, 1, 2, 3].map(i => [0, 1, 2, 3].map(j => X.reduce((s, r) => s + r[i] * r[j], 0)));
const coef = [0, 1, 2].map(o => solve(XtX, [0, 1, 2, 3].map(i => X.reduce((s, r, k) => s + r[i] * Y[k][o], 0))));
const f = (v) => v.toFixed(3);
const [R, G, Bc] = coef;
console.error(`dy=${dy} samples=${X.length}`);
console.log(`colorchannelmixer=rr=${f(R[0])}:rg=${f(R[1])}:rb=${f(R[2])}:gr=${f(G[0])}:gg=${f(G[1])}:gb=${f(G[2])}:br=${f(Bc[0])}:bg=${f(Bc[1])}:bb=${f(Bc[2])}`);
console.error(`offsets r=${f(R[3])} g=${f(G[3])} b=${f(Bc[3])} (applied via curves shift if large)`);
