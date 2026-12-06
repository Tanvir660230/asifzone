// Owner 2026-11-29: "left side text smaller, keep only the highlighted words".
// For each block: keep only lines that carry *brass* or _underline_ (else the biggest line), drop the sub line, scale text.
// Original blocks are kept once in "blocksFull" so this can be re-run or undone.
// usage: node compact.mjs projects/<name>.json [scale=0.75] [--dry]
import fs from 'node:fs';
const [file, sc = '0.75', dry] = process.argv.slice(2);
const C = JSON.parse(fs.readFileSync(file, 'utf8'));
const S = Number(sc);
const full = C.blocksFull || C.blocks;
const marked = (l) => /\*[^*]+\*|_[^_]+_/.test(l.t);
C.blocksFull = full;
C.blocks = full.map((b) => {
  if (b.type || !b.lines) return b;                // offer/cta/other types untouched
  const n = { ...b };
  let keep = b.keep ? b.keep.map((i) => b.lines[i]) : b.instant ? b.lines : b.lines.filter(marked);   // the hook stays whole
  if (!keep.length) keep = [b.lines.reduce((a, l) => (l.size > a.size ? l : a))];
  const FIX = { '*৩-লেয়ার* বন্ডেড': '*৩-লেয়ার* বন্ডেড ফেব্রিক', 'পরে, *চেক করে* তারপর পেমেন্ট': '*চেক করে* তারপর পেমেন্ট' };
  n.lines = keep.map((l) => ({ ...l, t: FIX[l.t] || l.t, size: Math.round(l.size * S) }));
  delete n.sub;
  return n;
});
C.compact = S;
for (const b of C.blocks) if (b.lines) console.log(JSON.stringify(b.at), b.lines.map((l) => `${l.t}(${l.size})`).join(' / '));
if (dry !== '--dry') fs.writeFileSync(file, JSON.stringify(C, null, 2));
