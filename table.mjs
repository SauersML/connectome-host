import { readFileSync } from 'node:fs';
for (const f of process.argv.slice(2)) {
  let r; try { r = JSON.parse(readFileSync(f, 'utf8')); } catch { console.log('TABLE', f, 'no result'); continue; }
  const rows = r.rows.slice(1), v = rows.map((x) => x.pick).sort((a, b) => a - b), p = (q) => Math.round(v[Math.min(v.length - 1, Math.floor(q * v.length))]);
  const kinds = {}; for (const x of rows) kinds[x.kind] = (kinds[x.kind] ?? 0) + 1;
  console.log(`TABLE ${f} | plans ${r.plans} | steps ${rows.length} ${JSON.stringify(kinds)} | plan ms: median ${p(0.5)}, 90% ${p(0.9)}, most ${p(1)}, sum ${Math.round(v.reduce((a, b) => a + b, 0))} | mean score ${Math.round(r.tally.S / r.rows.length)}, loss ${Math.round(r.tally.loss / r.rows.length)}, tokens ${Math.round(r.tally.tokens / r.rows.length)} | rewritten after the first ${(r.tally.rewritten / 1e6).toFixed(2)} million tokens | moved ${r.tally.moved}, asked ${r.tally.asked}`);
}
