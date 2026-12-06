// Tahafi ad video pipeline (4K square). One JSON per video in ./projects.
//   node make.mjs projects/<name>.json all          -> audio + base + overlay + compose + check
//   node make.mjs projects/<name>.json preview 12.5,48.3,55   -> preview sheet of overlay on source frames
//   steps: audio | base | overlay | compose | check  (run one at a time to redo just that part)
// Needs: ffmpeg/ffprobe on PATH, Node 20+, Playwright from the Asif Zone repo (see PLAYWRIGHT below).
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { fileURLToPath } from 'node:url';
const KIT = path.dirname(fileURLToPath(import.meta.url));
const PLAYWRIGHT = path.resolve(KIT, '../../../../node_modules/.pnpm/playwright@1.62.1/node_modules/playwright/package.json');
const [cfgPath, step = 'all', arg] = process.argv.slice(2);
if (!cfgPath) { console.log('usage: node make.mjs projects/<name>.json [all|audio|base|overlay|compose|check|preview <t1,t2>]'); process.exit(1); }
const C = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
const FPS = C.fps || 24;
const SF = Math.round(C.start * FPS), EF = Math.round(C.end * FPS);          // source frames kept [SF, EF)
const TAILF = Math.round((C.endCard || 3.625) * FPS);
const NT = EF - SF + TAILF, TOT = NT / FPS, ECS = (EF - SF) / FPS;            // total frames / seconds, end card start (output s)
const out = (s) => +(s - C.start).toFixed(4);                                  // source -> output seconds
const WORK = path.join(os.tmpdir(), 'tahafi-video', C.name);
fs.mkdirSync(WORK, { recursive: true });
const F = (n) => path.join(WORK, n);

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: opts.capture ? 'pipe' : 'inherit', encoding: 'utf8', cwd: opts.cwd || KIT, maxBuffer: 1 << 28 });
  if (r.status !== 0 && !opts.allowFail) { console.error(r.stderr || ''); throw new Error(`${cmd} failed (${r.status})`); }
  return (r.stdout || '') + (r.stderr || '');
}
const ff = (args, o) => run('ffmpeg', ['-hide_banner', '-v', 'error', '-stats', '-y', ...args], o);

// ---------- audio: voice clean-up + music bed, two-pass loudnorm ----------
function audio() {
  const A = C.audio || {};
  const fadeOut = (TOT - 2.4).toFixed(3);
  // "boost": [[fromSrc, toSrc, dB], ...] lifts quietly spoken bits (e.g. export 3 opens softly) before the clean-up chain
  const boost = (A.boost || []).map(([a, b, db]) => `volume=${db}dB:enable='between(t\\,${out(a)}\\,${out(b)})',`).join('');
  // the denoiser also eats very soft speech, so it is switched off inside boosted spans
  const dnOff = (A.boost || []).map(([a, b]) => `between(t\\,${out(a)}\\,${out(b)})`).join('+');
  const dnEn = dnOff ? `:enable='not(${dnOff})'` : '';
  const voice = `[0:a]atrim=start=${C.start}:end=${C.end},asetpts=PTS-STARTPTS,aresample=48000,${boost}highpass=f=80,` +
    `arnndn=m=${A.denoiseModel || 'bd.rnnn'}:mix=${A.denoiseMix ?? 0.95}${dnEn},afftdn=nr=10:nf=-60${dnEn},` +
    `equalizer=f=220:t=q:w=1:g=-2,equalizer=f=3200:t=q:w=1.2:g=2,deesser=i=0.35,` +
    `acompressor=threshold=-22dB:ratio=2.5:attack=8:release=200:makeup=2,alimiter=limit=0.95,afade=t=in:d=0.006,afade=t=out:st=${(ECS - 0.15).toFixed(3)}:d=0.15,apad=whole_dur=${TOT},asplit[voice][key]`;
  const bed = A.musicUnder ?? 0.11, endVol = A.musicEnd ?? 0.32, ramp = A.musicRamp ?? 1.6;   // slow, small swell under the end card (a fast +15 dB jump sounded like a thump)
  const music = `[1:a]atrim=start=${A.musicStart || 0}:duration=${TOT},asetpts=PTS-STARTPTS,aresample=48000,` +
    `equalizer=f=2200:t=q:w=1.6:g=-6,equalizer=f=300:t=q:w=1:g=-2,` +
    `volume=eval=frame:volume='st(0\\,clip((t-${ECS})/${ramp}\\,0\\,1));${bed}+${(endVol - bed).toFixed(3)}*ld(0)*ld(0)*(3-2*ld(0))',afade=t=out:st=${fadeOut}:d=2.4:curve=qsin[mus]`;
  const g = `${voice};${music};[mus][key]sidechaincompress=threshold=0.02:ratio=6:attack=30:release=450:makeup=1[duck];[voice][duck]amix=inputs=2:normalize=0:duration=first`;
  const inputs = ['-i', C.source, '-i', C.music];
  const m = run('ffmpeg', ['-hide_banner', ...inputs, '-filter_complex', `${g},loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json`, '-f', 'null', '-'], { capture: true });
  const j = JSON.parse(m.slice(m.lastIndexOf('{'), m.lastIndexOf('}') + 1));
  ff([...inputs, '-filter_complex', `${g},loudnorm=I=-14:TP=-1.5:LRA=11:measured_I=${j.input_i}:measured_TP=${j.input_tp}:measured_LRA=${j.input_lra}:measured_thresh=${j.input_thresh}:offset=${j.target_offset}:linear=true,alimiter=limit=0.79:attack=1:release=60:level=false,aresample=48000,atrim=duration=${TOT}`, '-c:a', 'pcm_s24le', F('audio.wav')]);
  console.log('audio ok, pass1', j.input_i, 'LUFS');
}

// ---------- base: trim, punch-in zooms (subpixel perspective), hold last frame for the end card ----------
function base() {
  const Z = C.zoom || {};
  const P = (c) => `gte(ld(0)\\,${out(c)})*exp(-(ld(0)-${out(c)})/0.5)`;
  const push = Z.push ? `+${Z.push[2]}*clip((ld(0)-${out(Z.push[0])})/${(Z.push[1] - Z.push[0]).toFixed(3)}\\,0\\,1)*lt(ld(0)\\,${out(Z.push[1])})` : '';
  const punches = (Z.punches || []).map(P).join('+') || '0';
  const z = `1${push}+${Z.amount ?? 0.06}*(${punches})`;
  const d = `st(0\\,in/${FPS});(1-1/(${z}))*W/2`, dw = `st(0\\,in/${FPS});W-(1-1/(${z}))*W/2`, dh = `st(0\\,in/${FPS});H-(1-1/(${z}))*H/2`;
  const win = [Z.push ? `between(t\\,0\\,${out(Z.push[1]) + 0.1})` : null, ...(Z.punches || []).map(c => `between(t\\,${out(c) - 0.05}\\,${out(c) + 3.4})`)].filter(Boolean).join('+') || '0';
  ff(['-i', C.source, '-an', '-vf', `trim=start_frame=${SF}:end_frame=${EF},setpts=PTS-STARTPTS,` +
    `perspective=x0='${d}':y0='${d}':x1='${dw}':y1='${d}':x2='${d}':y2='${dh}':x3='${dw}':y3='${dh}':interpolation=cubic:eval=frame:enable='${win}',` +
    // colour grade on the footage only (overlays/brand colours stay exact): "gradeFile": "grade-iphone.txt" in the project
    (C.gradeFile ? fs.readFileSync(path.join(KIT, C.gradeFile), 'utf8').trim() + ',' : '') +
    `tpad=stop_mode=clone:stop_duration=${(TAILF / FPS).toFixed(4)}`, '-frames:v', String(NT), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '6', '-pix_fmt', 'yuv420p10le', '-r', String(FPS), F('base.mkv')]);
}

// ---------- overlay: render the page to transparent 2160 PNGs (resumable, retries) ----------
async function serve() {
  const types = { '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.html': 'text/html; charset=utf-8', '.json': 'application/json' };
  const srv = http.createServer((req, res) => {
    const u = decodeURIComponent(req.url.split('?')[0]);
    let f = u === '/config.json' ? path.resolve(cfgPath) : u.startsWith('/img/') ? path.join(C.colors.imageDir, u.slice(5)) : path.join(KIT, u);
    if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': types[path.extname(f).toLowerCase()] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  }).listen(0);
  const { chromium } = createRequire(PLAYWRIGHT)('playwright');
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1080, height: 1080 }, deviceScaleFactor: 2 });
  await page.goto(`http://127.0.0.1:${srv.address().port}/${C.overlay || 'overlay.html'}`);
  await page.waitForFunction(() => window.isReady && window.isReady(), null, { timeout: 60000 });
  return { page, close: async () => { await browser.close(); srv.close(); } };
}
async function shoot(page, t, file) {
  await page.evaluate(tt => window.setTime(tt), t);
  for (let i = 0; ; i++) { try { await page.screenshot({ path: file, omitBackground: true }); return; } catch (e) { if (i >= 3) throw e; await new Promise(r => setTimeout(r, 1500)); } }
}
async function overlay() {
  const dir = F('ov'); fs.mkdirSync(dir, { recursive: true });
  for (let pass = 0; pass < 3; pass++) {
    try {
      const { page, close } = await serve();
      for (let n = 0; n < NT; n++) {
        const file = path.join(dir, `f_${String(n).padStart(5, '0')}.png`);
        if (fs.existsSync(file) && fs.statSync(file).size > 0) continue;
        await shoot(page, C.start + n / FPS, file);
        if (n % 200 === 0) console.log('overlay', n, '/', NT);
      }
      await close(); break;
    } catch (e) { console.log('overlay render crashed, resuming:', e.message.split('\n')[0]); }
  }
  const have = fs.readdirSync(dir).filter(f => f.startsWith('f_')).length;
  if (have < NT) throw new Error(`overlay incomplete: ${have}/${NT}`);
  console.log('overlay ok', have);
}

// ---------- compose: base + glass blur under size card + blurred still under end card + overlay ----------
function compose() {
  // glass rect = the size card's CSS rect x2 (v2 overlay sets size.rect; v1 card is 48,800 984x236); corner radius 20/28 css
  const [rx, ry, rw, rh] = C.size?.rect || [48, 800, 984, 236];
  const GX = rx * 2, GY = ry * 2, GW = rw * 2, GH = rh * 2, R = C.size?.rect ? 40 : 56;
  const mask = path.join(KIT, `glassmask-${GW}x${GH}.png`);
  if (!fs.existsSync(mask)) ff(['-f', 'lavfi', '-i', `color=c=black:s=${GW}x${GH}`, '-vf', `format=gray,geq=lum='255*lte(pow(max(max(${R}-X\\,X-(W-${R + 1}))\\,0)\\,2)+pow(max(max(${R}-Y\\,Y-(H-${R + 1}))\\,0)\\,2)\\,${R * R})',gblur=sigma=1`, '-frames:v', '1', mask]);
  const inputs = ['-i', F('base.mkv')], parts = [];
  let last = '0:v', idx = 1;
  if (C.size) {
    const gin = out(C.size.at[0]), gout = +(out(C.size.at[1]) - 0.35).toFixed(3), gs = Math.max(0, gin - 0.4), gdur = (gout - gs + 0.6).toFixed(3);
    inputs.push('-ss', String(gs), '-t', gdur, '-i', F('base.mkv'), '-loop', '1', '-framerate', String(FPS), '-t', gdur, '-i', mask);
    parts.push(`[${idx}:v]crop=${GW}:${GH}:${GX}:${GY},gblur=sigma=36,eq=brightness=-0.06,format=yuva420p10le,setpts=PTS-STARTPTS+${gs}/TB[gc]`,
      `[${idx + 1}:v]format=gray,scale=${GW}:${GH},setpts=PTS-STARTPTS+${gs}/TB[gm]`,
      `[gc][gm]alphamerge,fade=in:st=${gin}:d=0.4:alpha=1,fade=out:st=${gout}:d=0.37:alpha=1[gl]`,
      `[${last}][gl]overlay=${GX}:${GY}:eof_action=pass[m2]`);
    last = 'm2'; idx += 2;
  }
  const es = +(ECS - 0.4).toFixed(4);
  inputs.push('-ss', String(es), '-t', (TOT - es + 0.2).toFixed(3), '-i', F('base.mkv'));
  parts.push(`[${idx}:v]gblur=sigma=44,eq=brightness=-0.04,format=yuva420p10le,setpts=PTS-STARTPTS+${es}/TB,fade=in:st=${ECS.toFixed(4)}:d=0.5:alpha=1[eb]`,
    `[${last}][eb]overlay=eof_action=pass[m3]`); idx++;
  inputs.push('-framerate', String(FPS), '-i', path.join(F('ov'), 'f_%05d.png'), '-i', F('audio.wav'));
  parts.push(`[m3][${idx}:v]overlay=format=auto,format=yuv420p[v]`);
  fs.mkdirSync(path.dirname(C.out), { recursive: true });
  ff([...inputs, '-filter_complex', parts.join(';'), '-map', '[v]', '-map', `${idx + 1}:a`, '-frames:v', String(NT),
    '-c:v', 'libx264', '-preset', C.preset || 'slow', '-crf', String(C.crf ?? 15), '-profile:v', 'high', '-level:v', '5.1', '-pix_fmt', 'yuv420p', '-r', String(FPS),
    '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-c:a', 'aac', '-b:a', '320k', '-movflags', '+faststart', C.out]);
}

// ---------- check: frames, duration, loudness, alpha sanity, contact sheet at every block ----------
function check() {
  const p = run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height,nb_frames', '-of', 'compact', C.out], { capture: true });
  const l = run('ffmpeg', ['-hide_banner', '-i', C.out, '-vn', '-af', 'ebur128=peak=true:framelog=quiet', '-f', 'null', '-'], { capture: true });
  const reinit = (run('ffmpeg', ['-hide_banner', '-framerate', String(FPS), '-i', path.join(F('ov'), 'f_%05d.png'), '-vf', 'scale=240:240,showinfo', '-f', 'null', '-'], { capture: true }).match(/ n: *0 /g) || []).length;
  console.log(p.trim()); console.log(l.split('Summary:')[1]?.trim()); console.log('overlay format resets (must be 1):', reinit);
  const times = [0, ...C.blocks.map(b => out(b.at[0]) + 0.9), ...(C.pointers || []).map(q => out(q.at[0]) + 1), C.colors ? out(C.colors.at[0]) + 2 : null, C.size ? out(C.size.at[0]) + 1.5 : null, C.size?.pill ? out(C.size.pill.at[0]) + 1 : null, TOT - 0.3].filter(x => x != null).sort((a, b) => a - b);
  const ins = []; times.forEach((t, i) => { ff(['-ss', String(t), '-i', C.out, '-frames:v', '1', '-vf', 'scale=480:480,format=yuvj420p', F(`chk_${i}.jpg`)], { capture: true }); ins.push('-i', F(`chk_${i}.jpg`)); });
  const cols = Math.ceil(Math.sqrt(times.length)), rows = Math.ceil(times.length / cols);
  const layout = times.map((_, i) => `${(i % cols) * 480}_${Math.floor(i / cols) * 480}`).join('|');
  ff([...ins, '-filter_complex', `xstack=inputs=${times.length}:layout=${layout}:fill=black`, '-frames:v', '1', F('check-sheet.jpg')], { capture: true });
  console.log('sheet:', F('check-sheet.jpg'), 'times:', times.map(t => t.toFixed(1)).join(' '));
}

// ---------- preview: overlay at given SOURCE times over source frames ----------
async function preview(list) {
  const ts = list.split(',').map(Number); const { page, close } = await serve(); const ins = [];
  for (const [i, t] of ts.entries()) {
    const png = F(`pv_${i}.png`); await shoot(page, t, png);
    ff(['-ss', String(Math.min(t, C.end - 0.05)), '-i', C.source, '-i', png, '-filter_complex', '[0:v][1:v]overlay,scale=540:540,format=yuvj420p', '-frames:v', '1', F(`pv_${i}.jpg`)], { capture: true });
    ins.push('-i', F(`pv_${i}.jpg`));
  }
  await close();
  const cols = Math.min(4, ts.length), layout = ts.map((_, i) => `${(i % cols) * 540}_${Math.floor(i / cols) * 540}`).join('|');
  if (ts.length === 1) { fs.copyFileSync(F('pv_0.jpg'), F('preview.jpg')); console.log('preview:', F('preview.jpg')); return; }
  ff([...ins, '-filter_complex', `xstack=inputs=${ts.length}:layout=${layout}:fill=black`, '-frames:v', '1', F('preview.jpg')], { capture: true });
  console.log('preview:', F('preview.jpg'));
}

console.log(`${C.name}: source frames ${SF}-${EF}, total ${NT} frames (${TOT.toFixed(2)} s), end card at ${ECS.toFixed(2)} s, work dir ${WORK}`);
if (step === 'audio' || step === 'all') audio();
if (step === 'base' || step === 'all') base();
if (step === 'overlay' || step === 'all') await overlay();
if (step === 'compose' || step === 'all') compose();
if (step === 'check' || step === 'all') check();
if (step === 'preview') await preview(arg);
