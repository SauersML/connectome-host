// What a full pass costs when the facts per message lie in rows of numbers instead of objects: 270,000 made-up messages, 18 per summary, ten
// summaries per higher one. Nothing here is the planner's code; it only times the kinds of pass the sketch speaks of. bun rows_bench.mjs
const N = 270_000, PER = 18, UP = 10, STEPS = 4, ALPHA = 0.7, HALF = 100_000, FLOOR = 0.2;
let s = 1;
const random = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
const raw = new Float64Array(N), salience = new Float64Array(N), previous = new Int32Array(N), external = new Uint8Array(N), changed = new Float64Array(N);
for (let i = 0; i < N; i++) { raw[i] = 1 + Math.floor(random() * 300); salience[i] = 0.2 + 0.8 * random(); previous[i] = i > N - 5000 ? 0 : 1 + Math.floor(random() * 3); changed[i] = Math.floor(random() * 900); }
const spans = []; // [from, to, first child, last child + 1], children before parents
let layer = [];
for (let i = 0; i + PER <= N - 5000; i += PER) { layer.push(spans.length); spans.push([i, i + PER, -1, -1]); }
while (layer.length > UP) {
  const next = [];
  for (let i = 0; i + UP <= layer.length; i += UP) { next.push(spans.length); spans.push([spans[layer[i]][0], spans[layer[i + UP - 1]][1], layer[i], layer[i + UP - 1] + 1]); }
  layer = next;
}
const M = spans.length, from = Int32Array.from(spans, (x) => x[0]), to = Int32Array.from(spans, (x) => x[1]), kid = Int32Array.from(spans, (x) => x[2]), kidEnd = Int32Array.from(spans, (x) => x[3]);
const fidelity = new Float64Array(N), continuity = new Float64Array(N), sumF = new Float64Array(M), sumC = new Float64Array(M), sumT = new Float64Array(M), cost = new Float64Array(M);
const hashA = new Uint32Array(N + 1), both = new Float64Array(1), halves = new Uint32Array(both.buffer);
const edges = Array.from({ length: STEPS }, (_, k) => 2 ** (k / STEPS));
const lower = []; for (let e = 0; e < 40; e++) for (const x of edges) lower.push(2 ** e * x);
const passes = {
  'fidelity and continuity of every message, a power per age step only': () => {
    let band = 0, factor = lower[0] ** -ALPHA, tokenBand = 0, recency = 1, age = 0;
    const stability = (tau) => 0.25 + 0.75 * 2 ** (-(tau < 8 ? 0 : 2 ** Math.floor(Math.log2(tau))) / 16);
    const stable = Float64Array.from({ length: 1024 }, (_, tau) => stability(tau));
    for (let i = N - 1, a = 1; i >= 0; i--, a++) {
      while (a >= lower[band + 1]) factor = lower[++band] ** -ALPHA;
      fidelity[i] = salience[i] * factor * raw[i];
      const mid = age + raw[i] / 2; age += raw[i];
      if (mid >= lower[tokenBand + 1]) { while (mid >= lower[tokenBand + 1]) tokenBand++; recency = mid >= 8 * HALF ? FLOOR : FLOOR + (1 - FLOOR) * 2 ** (-lower[tokenBand] / HALF); }
      continuity[i] = salience[i] * raw[i] * recency * stable[Math.min(1023, 900 - changed[i])];
    }
  },
  'three sums per summary, from the messages up': () => {
    for (let k = 0; k < M; k++) {
      let f = 0, c = 0, t = 0;
      if (kid[k] < 0) for (let i = from[k]; i < to[k]; i++) { f += fidelity[i]; c += continuity[i]; t += raw[i]; }
      else for (let j = kid[k]; j < kidEnd[k]; j++) { f += sumF[j]; c += sumC[j]; t += sumT[j]; }
      sumF[k] = f; sumC[k] = c; sumT[k] = t;
    }
  },
  'the check over every message, as the search has it (one of its two lanes, twice the mixing)': () => {
    for (let i = 0; i < N; i++) {
      both[0] = fidelity[i]; let a = Math.imul(halves[0] ^ Math.imul(i + 1, 0x9e3779b1), 0x85ebca6b) ^ halves[1];
      both[0] = continuity[i]; a = Math.imul(a ^ halves[0], 0xc2b2ae35) ^ halves[1]; a ^= a >>> 15;
      both[0] = raw[i]; a = Math.imul(a ^ halves[1], 0x27d4eb2f) ^ (previous[i] + 2); a ^= a >>> 13;
      hashA[i + 1] = hashA[i] ^ a ^ external[i];
    }
  },
  '32 passes of the short proof over the summaries': () => {
    for (let pass = 0; pass < 32; pass++) {
      const slope = pass * 1e-3;
      for (let k = 0; k < M; k++) {
        let open = 0;
        if (kid[k] < 0) open = slope * sumT[k]; else for (let j = kid[k]; j < kidEnd[k]; j++) open += cost[j];
        cost[k] = Math.min(open, sumF[k] + slope * 200);
      }
    }
  },
};
console.log(`${N} messages, ${M} summaries, ${typeof Bun === 'undefined' ? 'node ' + process.version : 'bun ' + Bun.version}`);
for (const [name, pass] of Object.entries(passes)) {
  const times = [];
  for (let k = 0; k < 40; k++) { const t = performance.now(); pass(); times.push(performance.now() - t); }
  const later = times.slice(5).sort((a, b) => a - b);
  console.log(`ROWS ${name}: first ${times[0].toFixed(1)} ms, median ${later[later.length >> 1].toFixed(2)} ms, slowest later ${later.at(-1).toFixed(1)} ms`);
}
// The same three sums read from objects through a map by id, as most passes do today.
const objects = Array.from({ length: N }, (_, i) => ({ id: `m${i}`, raw: raw[i], fidelity: fidelity[i], continuity: continuity[i], levels: [0, 1, 2], hashes: ['a', 'b', 'c'] }));
const order = objects.map((o) => o.id), byId = new Map([...objects].sort(() => random() - .5).map((o) => [o.id, o]));
const slow = [];
for (let k = 0; k < 15; k++) { const t = performance.now(); let f = 0; for (const id of order) { const o = byId.get(id); f += o.raw + o.fidelity + o.continuity; } slow.push(performance.now() - t); }
console.log(`ROWS for comparison, one pass by id through a map: median ${slow.sort((a, b) => a - b)[7].toFixed(1)} ms`);
console.log(`kept ${(sumF[M - 1] + cost[M - 1] + hashA[N]).toExponential(3)}`);
