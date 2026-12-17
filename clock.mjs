// Collects the clocks timers.py put in: median and sum per section, printed at the end.  bun --preload ./clock.mjs shape.mjs ...
const seen = new Map(); let last = 0, builds = 0;
globalThis.clock = (name) => { const now = performance.now(); if (name === 'start') builds++; else { if (!seen.has(name)) seen.set(name, []); seen.get(name).push(now - last); } last = performance.now(); };
process.on('exit', () => { for (const [name, t] of seen) { const s = [...t].sort((a, b) => a - b); console.error(`CLOCK ${s[s.length >> 1].toFixed(1).padStart(7)} ms median, ${(t.reduce((a, b) => a + b, 0) / t.length).toFixed(1).padStart(7)} mean, ${String(t.length).padStart(3)} times  ${name}`); } });
