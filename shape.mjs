// A made-up history of messages and summaries; the planning step alone, timed.  bun shape.mjs <tree> [steps]
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [tree, compiles = '40'] = process.argv.slice(2);
const num = (name, value) => Number(process.env[name] ?? value);
const load = (file) => import(pathToFileURL(resolve(tree, typeof Bun !== 'undefined' ? `src/adaptive/${file}.ts` : `dist/src/adaptive/${file}.js`)).href);
const [{ Picker }, { KvUnifiedStrategy }, { SummaryTree }, { renderLayout }] =
  await Promise.all(['picker', 'strategies/kv-unified', 'summary-tree', 'render-offsets'].map(load));

let state = 20261215 + 7919 * Number(process.env.SEED ?? 0);
const random = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32);
const normal = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
const MIXED = process.env.SHAPE === '2', LONG = MIXED || process.env.SHAPE === '1', AGE = Number(process.env.AGE ?? 0), GAPS = Number(process.env.GAPS ?? 2), WARM = Number(process.env.WARM ?? 0);
const WALL = 860_000, TAIL = LONG ? 160_000 : 300_000, HEAD = MIXED ? 30 : LONG ? 15 : 40;
const failed = new Set(GAPS === 2 ? [900, 1_800] : Array.from({ length: GAPS }, (_, k) => Math.round((k + 0.5) * 2_350 / GAPS)));
const chunks = [], summaries = new Map(), recall = new Map();
const sized = (median, mean) => median * Math.exp(Math.sqrt(2 * Math.log(mean / median)) * normal());
let turn = [];
const next = (n) => {
  if (!turn.length) {
    turn.push([sized(100, 300), 1, false]);
    for (let k = Math.floor(Math.log(1 - random()) / Math.log(1 - 1 / 5)); k > 0; k--) turn.push([sized(50, 100), 0.2, true], [sized(400, 800), 0.2, false]);
    turn.push([sized(1_000, 1_200), 1, false]);
    turn.reverse();
  }
  const [tokens, salience, call] = turn.pop();
  return { rawTokens: Math.min(12_000, Math.max(8, Math.round(tokens * (n < 200_000 ? 0.3 : 0.8)))), salience, call };
};
const append = () => {
  const n = chunks.length;
  chunks.push({
    id: `${(n * 2654435761 % 4294967296).toString(16).padStart(8, '0')}-4c1d-4e5f-9a7b-${String(n).padStart(12, '0')}`, sequence: n,
    rawTokens: Math.min(12_000, Math.max(8, Math.round(180 * Math.exp(1.1 * normal())))), currentResolution: 0, lockedByAgent: false, pinned: false, ...(MIXED ? next(n) : {}),
  });
};
let landed = [];
const slots = [[], []];
let covered = HEAD, pending = [];
const put = (level, sources, first, last) => {
  const slot = (slots[level] ??= []).length;
  const id = `L${level}-${slot}`;
  landed.push(level);
  summaries.set(id, { id, level, content: '', tokens: 1_500, sourceLevel: level - 1, sourceIds: sources, sourceRange: { first, last }, created: 0 });
  recall.set(id, MIXED ? Math.min(6_000, Math.max(200, Math.round(1_200 * Math.exp(0.6 * normal())))) : 900 + Math.floor(random() * 1_500));
  slots[level].push(id);
  if (level > 1) for (const source of sources) summaries.set(source, { ...summaries.get(source), parentId: id });
};
const merge = (now) => {
  for (let level = 1; level < 7; level++) {
    const above = (slots[level + 1] ??= []);
    while (slots[level] && slots[level].length >= 6 * (above.length + 1)) {
      const sources = slots[level].slice(6 * above.length, 6 * above.length + 6);
      if (sources.includes(null) || (level === 1 && failed.has(above.length))) { above.push(null); continue; }
      const place = `${level}:${above.length}`;
      if (now >= 0 && !pending.some((p) => p.place === place)) pending.push({ place, due: now + 6 });
      if (now >= 0 && pending.find((p) => p.place === place).due > now) break;
      put(level + 1, sources, summaries.get(sources[0]).sourceRange.first, summaries.get(sources[5]).sourceRange.last);
    }
  }
};
const tailStart = () => { let at = chunks.length, sum = 0; while (at > HEAD && sum + chunks[at - 1].rawTokens <= TAIL) sum += chunks[--at].rawTokens; return at; };
const compress = (now) => {
  for (const until = tailStart(); ;) {
    let size = MIXED ? 0 : 14 + Math.floor(random() * 10);
    if (MIXED) for (let sum = 0; covered + size < until && (sum < 3_000 || size < 4 || chunks[covered + size - 1].call); size++) sum += chunks[covered + size].rawTokens;
    if (MIXED && covered + size >= until) break;
    if (covered + size > until) break;
    const ids = chunks.slice(covered, covered + size).map((c) => c.id);
    put(1, ids, ids[0], ids[size - 1]);
    for (let k = covered; k < covered + size; k++) chunks[k].l1Id = slots[1].at(-1);
    covered += size;
  }
  merge(now);
};
for (let n = 0; n < num('SIZE', 270_000); n++) append();
compress(-1);
for (let k = 0; k < (MIXED ? 0 : 25); k++) chunks[HEAD + Math.floor(random() * 260_000)].pinned = true;

const policy = {
  alpha: 0.7, budgetLowRatio: 0.6, budgetHighRatio: 0.85, budgetUnderLambda: 1_000, budgetOverLambda: 4_000,
  cacheLambda: 1, cacheScale: 100_000, cacheReadPrice: 0.1, cacheWritePrice: 2,
  continuityLambda: 1, continuityScale: 100_000, continuityRecencyHalfLifeTokens: 100_000, continuityRecencyFloor: 0.2,
  continuityStableHalfLife: 16, continuityStableFloor: 0.25, ageBandSteps: 4,
};
const MEMORY = process.env.MEMORY, now = () => { const m = process.memoryUsage(), mb = (x) => Math.round(x / 2 ** 20); return { rss: mb(m.rss), heap: mb(m.heapUsed), arrays: mb(m.arrayBuffers) }; };
const resetPeak = () => writeFileSync('/proc/self/clear_refs', '5'), peak = () => Math.round(/VmHWM:\s+(\d+)/.exec(readFileSync('/proc/self/status', 'utf8'))[1] / 1024);
if (MEMORY) spawn('python3', [new URL('sample.py', import.meta.url).pathname, String(process.pid), MEMORY], { stdio: 'ignore' }).unref();
const reuse = {}, beside = {}, differs = { cut: 0, requests: 0, score: 0 };
let presentation, cache;
const rows = [], digest = createHash('sha256'), plans = createHash('sha256'), tally = { S: 0, moved: 0, asked: 0, rewritten: 0, loss: 0, tokens: 0 };
for (let n = 0; n < Number(compiles); n++) {
  landed = [];
  let memory;
  if (n) { for (let k = LONG ? Math.min(40 * num('GROW', 1), Math.max(1, Math.round(num('GROW', 1) * 4 * Math.exp(0.9 * normal())))) : 3 + Math.floor(random() * 22); k > 0; k--) append(); compress(n); }
  const at = tailStart(), sum = (from, to) => { let t = 0; for (let k = from; k < to; k++) t += chunks[k].rawTokens; return t; };
  const inputs = {
    chunks: chunks.map(({ call, ...c }, k) => ({ ...c, salience: k < HEAD || k >= at ? undefined : c.salience, pinned: c.pinned || k < HEAD || k >= at, currentResolution: presentation?.leaves.get(c.id)?.level ?? 0 })),
    summaries: new Map(summaries), recallPairTokens: new Map(recall), headTokens: sum(0, HEAD), tailTokens: sum(at, chunks.length),
    headChunkIds: new Set(chunks.slice(0, HEAD).map((c) => c.id)), tailChunkIds: new Set(chunks.slice(at).map((c) => c.id)),
  };
  const options = {
    policy, adoptEpsilon: num('EPS', 3_000), tokenBucketSize: num('TB', 50_000), continuityBucketSize: num('CB', 50_000), fidelityBucketSize: num('FB', 100_000), labelCeiling: num('LC', 100_000),
    treeifyNonContiguousSummaries: false, preserveGapBearingSummaries: false, hysteresisCertificate: true, requireExplicitPolicy: true,
    continuityMultiplier: 1, reuse, latentDemand: { mergeThreshold: 6, fallbackRecallTokens: 2_000, maxCandidates: 16, mode: 'joint' },
    ...(presentation ? { presentation } : {}), ...(cache ? { cache } : {}), currentImmutablePrefixHash: 'prefix',
  };
  const strategy = new KvUnifiedStrategy(options);
  globalThis.whyFirst = globalThis.whyBound = undefined; globalThis.probes = []; globalThis.pricedNotes = []; globalThis.MODE = process.env.MODE ?? 'today'; globalThis.FIRST = process.env.FIRST === '1';
  if (MEMORY) { globalThis.searches = []; globalThis.ties = { built: 0, characters: 0, inPrunes: 0, held: 0 }; memory = { landed: landed.filter((level) => level > 1), before: now(), from: Date.now() }; resetPeak(); }
  const t0 = performance.now();
  const result = new Picker(strategy).run(inputs, { totalBudget: WALL, targetBudget: WALL * 0.875, slack: 0.125 });
  const t1 = performance.now();
  if (MEMORY) { memory.to = Date.now(); memory.peak = peak(); memory.after = now(); memory.searches = globalThis.searches; memory.ties = { ...globalThis.ties }; memory.ceiling = strategy.lastTimings.ceiling; }
  const currentSeq = (presentation?.currentSeq ?? AGE) + 1;
  let made = null;
  const summaryTree = () => made ??= (reuse.tree ? SummaryTree.derive(reuse.tree, inputs) : null) ?? new SummaryTree(inputs);
  const ordered = reuse.forest.orderedLeaves(), leaves = new Map();
  for (const chunk of inputs.chunks) {
    const level = result.levelAt(chunk.sequence, chunk.id), leaf = ordered[chunk.sequence];
    const repHash = leaf.repHashes[leaf.availableLevels.indexOf(level)], before = presentation?.leaves.get(chunk.id);
    leaves.set(chunk.id, before && before.repHash === repHash && before.level === level ? before : { repHash, level, lastChangedSeq: n <= WARM ? currentSeq - AGE : currentSeq });
  }
  const last = strategy.lastResult;
  const solved = last.feasible && last.cacheRelevant && result.levelsBySequence !== undefined && last.selected.levels === result.levelsBySequence ? last.selected.layout : null;
  const layout = solved ?? renderLayout(inputs, summaryTree(), result.finalResolutions);
  if (made) reuse.tree = made;
  const t2 = performance.now();
  const least = reuse.forest.minimumTokens().floorTokens;
  const t3 = performance.now();
  if (MEMORY) memory.wholePeak = peak();
  const s = last.selected, t = strategy.lastTimings, why = last.certificate ? `proved in ${last.certificate.passes}` : globalThis.whyFirst;
  let gap, besideMs;
  if (process.env.CHECK) {
    const search = new KvUnifiedStrategy({ ...options, reuse: beside, hysteresisCertificate: false });
    const began = performance.now();
    const full = new Picker(search).run(inputs, { totalBudget: WALL, targetBudget: WALL * 0.875, slack: 0.125 });
    besideMs = performance.now() - began;
    if (inputs.chunks.some((c) => full.levelAt(c.sequence, c.id) !== result.levelAt(c.sequence, c.id))) differs.cut++;
    if (JSON.stringify(full.produced) !== JSON.stringify(result.produced)) differs.requests++;
    if (search.lastResult.selected.score !== s.score) differs.score++;
    gap = s.score - search.lastResult.bestScoreUnder(0, 0);
  }
  const cut = new Uint8Array(chunks.length);
  for (const chunk of inputs.chunks) cut[chunk.sequence] = result.levelAt(chunk.sequence, chunk.id);
  digest.update(cut);
  plans.update(cut); plans.update(JSON.stringify([s.renderedTokens, result.produced, result.finalTokens]));
  tally.S += s.score; tally.loss += s.fidelityLoss; tally.tokens += s.renderedTokens; if (n > 0) tally.rewritten += s.cacheChurn / 1.9; tally.moved += result.moves > 0 ? 1 : 0; tally.asked += result.produced?.length ?? 0;
  digest.update(JSON.stringify([s.renderedTokens, s.fidelityLoss, s.continuityLoss, s.cacheChurn, s.budgetPenalty, s.score, last.cacheFloor, last.continuityFloor,
    last.certificate ?? null, result.produced, result.finalTokens, result.moves, strategy.lastDemandEvaluations, layout, [...leaves.values()].reduce((a, l) => a + l.lastChangedSeq, 0)]));
  rows.push({ kind: n === 0 ? 'first' : last.certificate ? 'certified' : result.moves > 0 ? 'moved' : 'searched', joint: t.demandSolves, plan: s.renderedTokens, moves: result.moves, why, gap, bound: last.certificate?.maxImprovement ?? globalThis.whyBound,
    ...(memory ? { memory } : {}), pick: t1 - t0, draft: t2 - t1, floor: t3 - t2, forest: t.forestMs, certificate: t.certificateMs, base: t.baseSolveMs, demand: t.demandMs });
  if (process.env.CHECK || process.env.STEPS) {
    const r = rows.at(-1), whole = (x) => (x === undefined || x === null ? '-' : Math.round(x));
    console.error(`STEP ${process.env.NAME ?? process.argv[2]} ${n} ${r.kind} plan ${r.plan} least ${least} head+tail ${inputs.headTokens + inputs.tailTokens} moves ${r.moves} above best ${whole(gap)} bound ${whole(r.bound)} ms ${whole(r.pick)} (cert ${whole(r.certificate)}, base ${whole(r.base)}, demand ${whole(r.demand)}/${r.joint}) full ${whole(besideMs)} labels ${last.enumeration?.statesVisited}/${last.enumeration?.maxCandidatesAtState} ${r.why ?? '-'} differs ${differs.cut}/${differs.requests}/${differs.score}`);
    (globalThis.pricedNotes ?? []).forEach((p, k) => console.error(`  PRICED ${k ? 'what-if' : 'live'} ${p.held ? 'holds' : p.took ? 'takes its own cut' : 'fails'} | S ${Math.round(p.S)} | gap plain ${Math.round(p.S - p.plain)}, priced ${Math.round(p.S - p.bound)} | best cut found ${Math.round(p.best ?? NaN)} | families ${p.families}, passes ${p.passes}, ${Math.round(p.ms)} ms`));
    const w1 = (x) => (Number.isFinite(x) ? Math.round(x) : '-');
    const best = last.certificate ? undefined : last.bestScoreUnder?.(0, 0);
    (globalThis.probes ?? []).forEach((p, k) => console.error(`  PROOF ${k ? 'what-if' : 'live'} ${p.held ? 'held' : p.why} at ${p.at ?? '-'} passes ${p.passes ?? '-'} | S ${w1(p.S)} = F ${w1(p.F)} + B ${w1(p.B)} | L ${w1(p.L)} | S-L ${w1(p.S - p.L)} | its cut: F+B ${w1(p.U)}, best full ${w1(p.full)} = F ${w1(p.cutF)} + B ${w1(p.cutB)} + moved ${w1(p.cutK)} + rewritten ${w1(p.cutC)}, tokens ${w1(p.cutT)} | family ${p.family ?? '-'}`));
    if (!last.certificate) console.error(`  SEARCH best ${w1(best)} chosen ${w1(s.score)} = F ${w1(s.fidelityLoss)} + B ${w1(s.budgetPenalty)} moved ${w1(s.continuityLoss)} rewritten ${w1(s.cacheChurn)} | memory ${JSON.stringify(t.subtree ?? null)} | asked ${result.produced?.length ?? '-'}`);
    if (performance.now() > 60_000 * Number(process.env.MINUTES ?? 20)) break;
  }
  const units = layout.units.length;
  presentation = { currentSeq, leaves };
  cache = { immutablePrefixHash: 'prefix', layout, markers: [Math.ceil(units / 2), units].map((unitIndex) => ({
    unitIndex, offset: layout.units[unitIndex]?.offset ?? layout.totalTokens })) };
}
console.log(JSON.stringify({ messages: chunks.length, summaries: summaries.size, digest: digest.digest('hex').slice(0, 16), plans: plans.digest('hex').slice(0, 16), tally, ...(process.env.CHECK ? { differs } : {}), rows }));
