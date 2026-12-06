// Build a project JSON from another one whose body is the same edit shifted in time
// (export 5 = export 4 + 0.417 s, export 6 = export 4 + 2.958 s after their own intros).
// usage: node derive.mjs <base.json> <offset> <bodyFrom(base s)> <overrides.json> <out.json>
// Every timed item of the base that starts at/after bodyFrom is shifted by offset; items before it are dropped
// and replaced by the overrides' intro blocks / zoom / leaks / start / end / topBar.
import fs from 'node:fs';
const [basePath, offArg, fromArg, ovPath, outPath] = process.argv.slice(2);
const B = JSON.parse(fs.readFileSync(basePath, 'utf8')), O = JSON.parse(fs.readFileSync(ovPath, 'utf8'));
const off = Number(offArg), from = Number(fromArg), s = (x) => +(x + off).toFixed(3);
const keep = (at) => at[0] >= from;
const out = { ...B, ...O };
out.blocks = [...(O.introBlocks || []), ...B.blocks.filter(b => keep(b.at)).map(b => ({ ...b, at: b.at.map(s), ...(b.ctaAt ? { ctaAt: s(b.ctaAt) } : {}) }))];
delete out.introBlocks;
out.pointers = (B.pointers || []).filter(p => keep(p.at)).map(p => ({ ...p, at: p.at.map(s) }));
if (B.colors) out.colors = { ...B.colors, at: B.colors.at.map(s) };
if (B.size) out.size = { ...B.size, at: B.size.at.map(s), hits: (B.size.hits || []).map(s), ...(B.size.pill ? { pill: { ...B.size.pill, at: B.size.pill.at.map(s) } } : {}) };
const bodyPunch = (B.zoom?.punches || []).filter(c => c >= from).map(s), bodyLeaks = (B.leaks || []).filter(c => c >= from).map(s);
out.zoom = { ...(B.zoom || {}), ...(O.zoom || {}), punches: [...(O.zoom?.punches || []), ...bodyPunch] };
if (!O.zoom?.push) delete out.zoom.push;
out.leaks = [...(O.leaks || []), ...bodyLeaks].filter((v, i, a) => a.indexOf(v) === i).sort((a, b) => a - b);
fs.writeFileSync(outPath, JSON.stringify(out, null, 2));
console.log('wrote', outPath, 'blocks', out.blocks.length, 'end', out.end);
