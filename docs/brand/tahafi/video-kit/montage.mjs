// Music-cut montage from silent camera clips -> square 2160 source for make.mjs (adds a silent audio track).
//   node montage.mjs projects/<name>.json      (uses "montage": {dir, cropX, shots:[[clip, srcSec, dur], ...]}, writes C.source)
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
const C = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const M = C.montage, FPS = C.fps || 25;
const args = [], parts = [];
M.shots.forEach(([clip, t, d, x], i) => {
  args.push('-ss', String(t), '-t', String(d + 0.2), '-i', `${M.dir}/${clip}.MP4`);
  const nf = Math.round(d * FPS);
  parts.push(`[${i}:v]fps=${FPS},trim=end_frame=${nf},setpts=PTS-STARTPTS,crop=1080:1080:${x ?? M.cropX}:0,scale=2160:2160:flags=lanczos,setsar=1,format=yuv420p10le[v${i}]`);
});
const n = M.shots.length;
const total = M.shots.reduce((s, x) => s + Math.round(x[2] * FPS), 0) / FPS;
args.push('-f', 'lavfi', '-t', String(total), '-i', 'anullsrc=r=48000:cl=stereo');
const g = parts.join(';') + ';' + M.shots.map((_, i) => `[v${i}]`).join('') + `concat=n=${n}:v=1:a=0[v]`;
const r = spawnSync('ffmpeg', ['-hide_banner', '-v', 'error', '-stats', '-y', ...args, '-filter_complex', g, '-map', '[v]', '-map', `${n}:a`,
  '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '8', '-pix_fmt', 'yuv420p10le', '-r', String(FPS), '-c:a', 'pcm_s16le', '-shortest', C.source], { stdio: 'inherit' });
if (r.status) process.exit(r.status);
console.log('montage', n, 'shots,', total.toFixed(2), 's ->', C.source);
