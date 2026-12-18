// What does context-manager read, parse and build between the store's open and the first request, and what grows with age?
// Everything is made up: the words, the sizes (round numbers), the tree of summaries. No model is called.
//   node|bun open-cost.mjs make  <tree> <store> <messages>      write the store: messages, summaries in sixes, chunk records
//   node|bun open-cost.mjs live  <tree> <store> [requests]      a few requests, each accepted, so the store holds a presentation
//   node|bun open-cost.mjs open  <tree> <store> [requests]      a restart: each step timed, with its store reads and its memory
// FACTS=1 one line of numbers per request: time, plan, what is sent anew, size, loss.
// PROFILE=<folder> writes a CPU profile per step (Node). DIAG=1 keeps the lines context-manager prints.
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [mode, tree, path, amount = '3'] = process.argv.slice(2);
const bun = typeof Bun !== 'undefined';
const { JsStore } = createRequire(resolve(tree, 'package.json'))('@animalabs/chronicle');
const { AutobiographicalStrategy, ContextManager } = await import(pathToFileURL(resolve(tree, bun ? 'src/index.ts' : 'dist/src/index.js')).href);
const print = console.log.bind(console), said = [];
const clock = process.env.CLOCK ? (await import('./clocks.mjs')).start(AutobiographicalStrategy, ContextManager) : null;
for (const k of ['error', 'warn', 'info', 'log']) console[k] = (...a) => { said.push(a.map(String).join(' ')); if (process.env.DIAG) print('  |', said.at(-1).slice(0, 1500)); };

const WIDTH = Number(process.env.WIDTH ?? 6);
let state = 20261217 + Number(process.env.SEED ?? 0);
const random = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32);
const normal = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
const sized = (median, mean) => median * Math.exp(Math.sqrt(2 * Math.log(mean / median)) * normal());
const WORDS = 'the agent context cache prefix token memory chunk summary message query answer result tool alpha beta gamma delta river stone window lamp'.split(' ');
// One long text of made-up words; every message is a piece of it from a random place.
const LONG = (() => { const w = []; for (let n = 0; n < 400_000;) { const x = WORDS[Math.floor(random() * WORDS.length)]; w.push(x); n += x.length + 1; } return w.join(' '); })();
const words = (tokens) => { const size = Math.max(4, Math.round(tokens * 4)), at = Math.floor(random() * (LONG.length - size)); return LONG.slice(at, at + size); };

const WALL = 860_000, SPARE = 16_000, HEAD = 10_000, RECENT = Number(process.env.WINDOW || 160_000), CHUNK = 3_000;
const membrane = { complete: async () => { throw new Error('no model here'); } };
const strategyOf = () => new AutobiographicalStrategy({
  adaptiveResolution: true, hierarchical: true, autoTickOnNewMessage: false, compressionModel: 'made-up', summaryParticipant: 'Agent',
  headWindowTokens: HEAD, recentWindowTokens: RECENT, targetChunkTokens: CHUNK, foldingStrategy: 'kv-unified',
  kvUnified: {
    policy: {
      alpha: 0.7, budgetLowRatio: 0.6, budgetHighRatio: 0.85, budgetUnderLambda: 1_000, budgetOverLambda: 4_000,
      cacheLambda: 1, cacheScale: 100_000, cacheReadPrice: 0.1, cacheWritePrice: 2,
      continuityLambda: 1, continuityScale: 100_000, continuityRecencyHalfLifeTokens: 100_000, continuityRecencyFloor: 0.2,
      continuityStableHalfLife: 16, continuityStableFloor: 0.25,
      ...(process.env.REWRITE ? { rewriteLambda: Number(process.env.REWRITE) } : {}),
    },
    tokenBucketSize: 50_000, continuityBucketSize: 50_000, fidelityBucketSize: 100_000, labelCeiling: 100_000,
    adoptEpsilon: 3_000, treeifyNonContiguousSummaries: false, preserveGapBearingSummaries: false, hysteresisCertificate: !process.env.FORCE,
  },
});
const mb = (x) => Math.round(x / 2 ** 20);
const status = (key) => Number(new RegExp(`${key}:\\s+(\\d+)`).exec(readFileSync('/proc/self/status', 'utf8'))[1]) * 1024;
const resetPeak = () => { try { writeFileSync('/proc/self/clear_refs', '5'); } catch { /* the peak then counts from the start */ } };
const gc = () => (bun ? Bun.gc(true) : globalThis.gc?.());

if (mode === 'make') {
  const wanted = Number(amount);
  const first = strategyOf();
  (await ContextManager.open({ path, namespace: 'agent', membrane, strategy: first })).close();
  const store = JsStore.openOrCreate({ path });
  // Turns: a question, some tool calls with their results, an answer. Older messages are shorter.
  const tokens = [], isCall = [], ids = [];
  let turn = [], call = 0, kindOfLast;
  for (let n = 0; n < wanted || turn.length; n++) {
    if (!turn.length && n === wanted - 1) turn.push(['asked', 300]);
    else if (!turn.length) {
      turn.push(['said', sized(100, 300)]);
      for (let k = Math.floor(Math.log(1 - random()) / Math.log(1 - 1 / 5)); k > 0; k--) turn.push(['call', sized(50, 100)], ['result', sized(400, 800)]);
      turn.push(['asked', sized(1_000, 1_200)]);
    }
    const [kind, size] = turn.pop();
    // The turn was pushed newest first: a result pops before its call would, so the pair is turned round here.
    const what = kind === 'result' ? 'call' : kind === 'call' ? 'result' : kind;
    const t = Math.min(12_000, Math.max(8, Math.round((what === 'call' ? 60 : what === 'result' ? 500 : size) * (n < wanted * 0.75 ? 0.3 : 0.8) * (0.5 + random()))));
    tokens[n] = t; isCall[n] = what === 'call' ? 1 : 0;
    if (what === 'call') call = n;
    kindOfLast = what;
    const content = what === 'call' ? [{ type: 'tool_use', id: `t${n}`, name: 'look', input: { q: words(t) } }]
      : what === 'result' ? [{ type: 'tool_result', toolUseId: `t${call}`, content: words(t) }] : [{ type: 'text', text: words(t) }];
    ids[n] = String(store.appendToStateJsonWithIdentity('messages', { participant: what === 'said' || what === 'call' ? 'Agent' : 'user', timestamp: 1.7e12 + n * 60_000, content }, 'id', 'sequence').id);
  }
  if (kindOfLast !== 'asked') ids.push(String(store.appendToStateJsonWithIdentity('messages', { participant: 'user', timestamp: 1.7e12 + ids.length * 60_000, content: [{ type: 'text', text: words(300) }] }, 'id', 'sequence').id)), tokens.push(300), isCall.push(0);
  const total = ids.length;
  if (store.getStateItemJson('messages', total - 1).id !== ids[total - 1]) throw new Error('ids are read wrongly');
  // Chunks close at 3,000 tokens and never between a call and its result; six summaries of a level make one of the next.
  const levels = [], chunks = [];
  let next = 0;
  const mint = (level, sourceIds, sourceRange) => {
    const text = `[@${next}] I remember ${words(Math.min(6_000, Math.max(200, 1_200 * Math.exp(0.57 * normal()))))}`;
    const s = { id: `L${level}-${next++}`, level, content: text, tokens: Math.ceil(text.length / 4), sourceLevel: level - 1, sourceIds, sourceRange, created: 1.7e12,
      responseContent: [{ type: 'text', text }], provenance: { stopReason: 'end_turn', requestHash: 'h'.repeat(64), model: 'made-up' } };
    (levels[level] ??= []).push(s);
    return s;
  };
  let at = 0;
  for (let sum = 0; at < total && sum < HEAD; at++) sum += tokens[at];
  let until = total;
  for (let sum = 0; until > at && sum < RECENT; until--) sum += tokens[until - 1];
  while (at < until) {
    let size = 0;
    for (let sum = 0; at + size < until && (sum < CHUNK || isCall[at + size - 1]); size++) sum += tokens[at + size];
    if (at + size >= until) break;
    const sourceIds = ids.slice(at, at + size);
    chunks.push({ id: `c-${chunks.length}`, sourceIds, compressed: true, summaryId: mint(1, sourceIds, { first: sourceIds[0], last: sourceIds.at(-1) }).id });
    at += size;
  }
  for (let level = 1; levels[level]?.length >= WIDTH; level++) {
    const row = levels[level];
    for (let k = 0; k + WIDTH <= row.length; k += WIDTH) {
      const six = row.slice(k, k + WIDTH);
      const parent = mint(level + 1, six.map((x) => x.id), { first: six[0].sourceRange.first, last: six[WIDTH - 1].sourceRange.last });
      for (const x of six) x.parentId = x.mergedInto = parent.id;
    }
  }
  // As a store holds them: in the order they were made, one record each.
  const all = levels.flat().sort((a, b) => Number(a.id.split('-')[1]) - Number(b.id.split('-')[1]));
  for (const s of all) store.appendToStateJson('agent/autobio:summaries', s);
  for (const c of chunks) store.appendToStateJson('agent/autobio:chunks', c);
  store.setStateJson('agent/autobio:counter', next);
  store.close();
  print(`MADE ${total} messages, ${Math.round(tokens.reduce((a, b) => a + b, 0) / 1e6)} million tokens, ${all.length} summaries by level ${levels.slice(1).map((l) => l.length).join('/')}, ${all.filter((s) => !s.parentId).length} without a parent, ${chunks.length} chunks`);
  process.exit(0);
}

// ---- One run: open, then requests. ----
const reads = new Map();
for (const name of Object.getOwnPropertyNames(JsStore.prototype)) {
  if (!/^(get|read|query|list|current|state|branch)/.test(name)) continue;
  const real = JsStore.prototype[name];
  if (typeof real !== 'function') continue;
  JsStore.prototype[name] = function (...a) {
    const start = performance.now();
    try { return real.apply(this, a); } finally {
      const key = `${name}(${typeof a[0] === 'string' ? a[0].replace('agent/', '') : ''})`, r = reads.get(key) ?? { n: 0, ms: 0 };
      r.n++; r.ms += performance.now() - start;
      reads.set(key, r);
    }
  };
}
let session;
if (process.env.PROFILE) { const { Session } = await import('node:inspector'); session = new Session(); session.connect(); session.post('Profiler.enable'); }
const rows = [];
async function step(name, run) {
  reads.clear(); gc(); resetPeak();
  if (session) session.post('Profiler.start');
  const cpu = process.cpuUsage(), start = performance.now();
  const value = await run();
  const ms = performance.now() - start, used = process.cpuUsage(cpu);
  if (session) session.post('Profiler.stop', (error, answer) => { if (!error) writeFileSync(join(process.env.PROFILE, `${name.replace(/\W+/g, '-')}.cpuprofile`), JSON.stringify(answer.profile)); });
  const peak = mb(status('VmHWM'));
  const list = [...reads].filter(([, r]) => r.ms >= 1 || r.n >= 1_000).sort((a, b) => b[1].ms - a[1].ms).slice(0, 7).map(([k, r]) => `${k} ${r.n}x ${Math.round(r.ms)}`);
  gc();
  const m = process.memoryUsage();
  rows.push({ name, ms: Math.round(ms) });
  print(`STEP ${name} | ${Math.round(ms)} ms, cpu ${Math.round((used.user + used.system) / 1e3)} | peak ${peak} MB, kept: rss ${mb(m.rss)}, heap ${mb(m.heapUsed)}, arrays ${mb(m.arrayBuffers)} | store ${Math.round([...reads.values()].reduce((s, r) => s + r.ms, 0))} ms: ${list.join(', ') || '-'}`);
  return value;
}
if (process.env.PRICED_ALL) globalThis.PRICED_ALL = true;
let strategy, manager, requests = 0, digest = '';
const { createHash } = await import('node:crypto');
const sent = createHash('sha256');
// JSC=1, Bun only: what the engine's own sampler sees of requests 4 and 5.
async function sampled(name, run) {
  if (!process.env.JSC || !/ [45]$/.test(name)) return run();
  const { profile } = await import('bun:jsc');
  let value;
  const seen = await profile(async () => { value = await run(); }, 500);
  print(seen.functions.split('\n').slice(0, 45).join('\n'));
  return value;
}
// FACTS=1: one JSON line per request. What is sent anew is read off the finished requests (everything after the last message that is
// the same as in the request before), not off the planner's own account.
let sentBefore = [];
const levelBefore = new Map();
function facts(name, result, t, r) {
  const now = result.messages.map(({ cacheBreakpoint, ...m }) => JSON.stringify(m)), size = now.reduce((s, m) => s + m.length, 0);
  let same = 0, kept = 0;
  while (same < now.length && now[same] === sentBefore[same]) kept += now[same++].length;
  if (process.env.EDGE && sentBefore.length) {
    const text = (m) => (m ? JSON.parse(m).content.map((b) => b.text ?? '').join('') : ''), a = sentBefore.slice(same, same + 2).map(text), b = now.slice(same, same + 2).map(text);
    const what = same === sentBefore.length ? 'only added to' : a[0] === b[0] + b[1] ? 'SPLIT: one message became two, same text' : b[0] === a[0] + a[1] ? 'JOINED: two messages became one, same text'
      : a[0] + a[1] === b[0] + b[1] ? 'CUT MOVED between two messages, same text' : 'other text';
    print(`EDGE ${name} | the first ${same} of ${sentBefore.length} messages are the same, now ${now.length} | ${what} | characters before ${a.map((x) => x.length)} now ${b.map((x) => x.length)} | sent anew ${size - kept}`);
  }
  const c = r?.feasible ? r.selected : null;
  let moved = 0;
  for (const id of c?.leafIds ?? c?.frontier.keys() ?? []) { const l = c.frontier.get(id) ?? 0; if (levelBefore.has(id) && levelBefore.get(id) !== l) moved++; levelBefore.set(id, l); }
  print('FACT ' + JSON.stringify({ request: name, ms: Math.round(rows.at(-1).ms), plan: Object.fromEntries(Object.entries(t).filter(([, v]) => typeof v === 'number').map(([k, v]) => [k, Math.round(v)])),
    proved: !!r?.certificate, again: !!t.subtree?.ceilingFallback, ceiling: t.ceiling ?? null, search: t.subtree ?? null, why: globalThis.why ?? null, moved: c ? moved : null, tokens: c ? Math.round(c.renderedTokens) : null, share: c ? +(c.renderedTokens / WALL).toFixed(4) : null, letters: size, anew: size - kept,
    loss: c ? Math.round(c.fidelityLoss) : null, budget: c ? Math.round(c.budgetPenalty) : null, score: c ? Math.round(c.score) : null }));
  sentBefore = now;
}
async function request(name) {
  clock?.begin();
  const result = await step(name, () => sampled(name, () => manager.compile({ maxTokens: WALL + SPARE, reserveForResponse: SPARE }, undefined, { kvUnifiedImmutablePrefixHash: 'prefix' })));
  const t = strategy._lastKvUnified?.lastTimings ?? {};
  const r = strategy._lastKvUnified?.lastResult;
  clock?.end(name, rows.at(-1).ms, (t.forestMs ?? 0) + (t.baseSolveMs ?? 0) + (t.demandMs ?? 0), Number(name.split(' ')[1]) <= 2, !!r?.certificate);
  print(`  plan ${Object.entries(t).filter(([, v]) => typeof v === 'number').map(([k, v]) => `${k} ${Math.round(v)}`).join(', ') || 'not seen'} | ${r?.certificate ? 'proved' : r?.feasible ? 'searched' : '-'}, cache ${r?.cacheRelevant ? 'counts' : 'does not count'} | ${result.messages.length} messages sent`);
  if (process.env.SCORES && r?.feasible) {
    const show = (c) => `score ${Math.round(c.score)} = fidelity ${Math.round(c.fidelityLoss)} + budget ${Math.round(c.budgetPenalty)} + rest ${Math.round(c.score - c.fidelityLoss - c.budgetPenalty)} (churn ${Math.round(c.cacheChurn)}, continuity ${Math.round(c.continuityLoss)}), ${Math.round(c.renderedTokens)} tokens`;
    const best = r.candidates.reduce((a, b) => (b.score < a.score ? b : a));
    print(`  chosen: ${show(r.selected)}\n  best of ${r.candidates.length}: ${best === r.selected ? 'the chosen one' : show(best)}`);
  }
  if (process.env.FACTS) facts(name, result, t, r);
  globalThis.why = undefined;
  if (process.env.FACTS && r?.feasible && r.selected.levels) {
    const levels = r.selected.levels, parts = 10, view = [];
    for (let p = 0; p < parts; p++) {
      const seen = {};
      for (let i = Math.floor(levels.length * p / parts); i < Math.floor(levels.length * (p + 1) / parts); i++) seen[levels[i]] = (seen[levels[i]] ?? 0) + 1;
      view.push(seen);
    }
    print('VIEW ' + JSON.stringify({ request: name, oldestFirst: view }));
  }
  if (globalThis.pricedNotes?.length) { for (const n of globalThis.pricedNotes) print('PRICED ' + JSON.stringify({ kept: Math.round(n.S), open: Math.round(n.S - n.bound), openWithoutPrice: Math.round(n.S - n.plain), held: n.held })); globalThis.pricedNotes = []; }
  sent.update(JSON.stringify(result.messages));
  const id = `r${process.pid}-${++requests}`;
  const markers = () => strategy.kvUnifiedPendingMarkerUnitIndices.map((_, ordinal) => ({ ordinal, prefixHash: `p${ordinal}`, estimatedOffset: 0 }));
  await step(`${name} accepted`, async () => {
    strategy.beginKvUnifiedSubmission({ submissionId: id, requestHash: id, layoutHash: id });
    strategy.reportKvUnifiedAccepted({ submissionId: id, acceptedAt: 1.8e12, wireReceipt: { requestHash: id, markers: markers() } });
  });
}
const store = await step('store opens', () => JsStore.openOrCreate({ path }));
strategy = strategyOf();
manager = await step('context manager opens', () => ContextManager.open({ store, namespace: 'agent', membrane, strategy }));
await request('request 1');
for (let k = 2; k <= Number(amount); k++) {
  await step(`message ${k}`, async () => {
    const id = manager.addMessage('user', [{ type: 'text', text: words(Number(k === 2 && process.env.LONG_ONCE ? process.env.LONG_ONCE : process.env.GROW ?? 200)) }]);
    manager.presentRows?.([id]);
  });
  await request(`request ${k}`);
}
digest = sent.digest('hex').slice(0, 12);
if (clock) print(clock.table());
if (clock && clock.calm() < 8) { print(`TOO FEW calm requests: ${clock.calm()} of ${rows.filter((x) => /^request \d+$/.test(x.name)).length}`); process.exitCode = 3; }
for (const [what, rule] of [['request', /^request \d+$/], ['answer noted', /accepted$/], ['message added', /^message/]]) {
  const list = rows.filter((x) => rule.test(x.name)).slice(2).map((x) => x.ms).sort((a, b) => a - b);
  print(`STEPS ${what}: median ${list[list.length >> 1]} ms, most ${list.at(-1)} of ${list.length}`);
}
manager.close(); store.close();
const upto = rows.findIndex((r) => r.name === 'request 1');
print(`TOTAL ${mode} ${bun ? 'bun' : 'node'} | to the first request ${rows.slice(0, upto + 1).reduce((s, r) => s + r.ms, 0)} ms | sent ${digest} | lines printed by context-manager ${said.length}`);
for (const line of new Set(said.map((l) => l.replace(/\d+/g, '#').slice(0, 160)))) if (/fail|refus|quarant|repair|drop|exceed|elide|warn/i.test(line)) print('  said:', line);
