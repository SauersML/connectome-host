// All open PRs together: a real connectome-host in up to three builds, on copies of one made-up store, with the same script.
//   bun joint.mjs --builds=<dir> --dir=<where stores may lie> --order=A,B,C --scale=0.35 --gib=20 --turns=200 --cycles=1 --seed=1
// For each build: a start with an empty disk cache, a second start, turns with tool calls, compressions and forks, then kills
// (SIGKILL) at five moments. After every stop the store is read by a process of its own: every message, tool result, summary and
// fork text the host had shown to the model must be there word for word, and the old part of the store unchanged.
// The way of killing and checking is that of tests/crash/host-start.mjs on SauersML/chronicle, branch breaker.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { connect } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { TOKEN, textOf } from './text.mjs';

if (!process.env.GITHUB_ACTIONS) throw new Error('this kills hosts, so it runs on a GitHub runner only');
const me = fileURLToPath(import.meta.url), here = dirname(me);
const option = (name, other) => process.argv.find((one) => one.startsWith(`--${name}=`))?.slice(name.length + 3) ?? other;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const builds = resolve(option('builds', 'builds'));
const hostOf = (build) => join(builds, build, 'node_modules/@animalabs/connectome-host');
const load = (build, name) => import(pathToFileURL(Bun.resolveSync(name, join(hostOf(build), 'src'))).href);
const sha = (v) => createHash('sha256').update(typeof v === 'string' ? v : JSON.stringify(v ?? null)).digest('hex').slice(0, 16);
const isMessages = (id) => /(^|\/)messages$/.test(id), isSummaries = (id) => id.endsWith('autobio:summaries'), isChunks = (id) => id.endsWith('autobio:chunks');
const STRATEGY = {
  type: 'autobiographical', compressionModel: 'zz-summary', adaptiveResolution: true, enforceBudget: true, headWindowTokens: 4_000, recentWindowTokens: Number(process.env.ZZ_TAIL || 113_446),
  maxMessageTokens: 10_000, foldingStrategy: 'kv-unified', compressionContextBudgetTokens: 300_000,
  kvUnified: {
    policy: {
      alpha: 0.7, budgetLowRatio: 0.6, budgetHighRatio: 0.85, budgetUnderLambda: 1_000, budgetOverLambda: 4_000, cacheLambda: 1, cacheScale: 100_000, cacheReadPrice: 0.1, cacheWritePrice: 2,
      continuityLambda: 1, continuityScale: 100_000, continuityRecencyHalfLifeTokens: 100_000, continuityRecencyFloor: 0.2, continuityStableHalfLife: 16, continuityStableFloor: 0.25,
    },
    tokenBucketSize: 50_000, continuityBucketSize: 50_000, fidelityBucketSize: 100_000, labelCeiling: 100_000,
    adoptEpsilon: 3_000, treeifyNonContiguousSummaries: false, preserveGapBearingSummaries: false, hysteresisCertificate: true,
  },
};
const BUDGET = 300_000, MAX_OUT = 16_384;

// ---------------------------------------------------------------- the readers and the maker, each a process of its own
if (process.argv[2] === '--ids') {
  const [, , , build, path] = process.argv, { JsStore } = await load(build, '@animalabs/chronicle');
  const store = JsStore.open({ path });
  console.log(JSON.stringify({ ids: store.listStates().map((one) => one.id), branches: store.listBranches().map((one) => one.name) }));
  store.close();
  process.exit(0);
}
if (process.argv[2] === '--spoil') {
  // Broken on purpose: one old message taken out, one old summary changed by a letter, or one new text taken out of its own list.
  const [, , , build, path, what, mark, home] = process.argv, { JsStore } = await load(build, '@animalabs/chronicle'), store = JsStore.open({ path });
  if (what === 'text') {
    const id = store.listStates().map((one) => one.id).filter(isMessages).find((one) => home === 'main' ? one === 'messages' : one.includes(`${home}-`) || one.includes(`${home}/`));
    const at = (store.getStateJson(id) ?? []).findIndex((m) => JSON.stringify(m.content ?? m).includes(textOf(mark)));
    if (at < 0) throw new Error(`${mark} is not in ${id}`);
    store.redactStateItems(id, at, at + 1);
  } else if (what === 'message') store.redactStateItems('messages', 20, 21);
  else { const id = store.listStates().map((one) => one.id).find((one) => isSummaries(one) && one.startsWith('agents/agent/')), list = store.getStateJson(id); list[3].content = list[3].content.replace(/a/, 'e'); store.setStateJson(id, list); }
  store.sync(); store.close();
  process.exit(0);
}
if (process.argv[2] === '--read') {
  // out: where the old part's hashes go (first reading) or are compared with. known: the marks the store must hold.
  const [, , , build, path, base, first, knownFile, whole] = process.argv, { JsStore } = await load(build, '@animalabs/chronicle');
  const store = JsStore.open({ path }), problems = [], counts = {};
  const ids = store.listStates().map((one) => one.id), get = (id) => store.getStateJson(id) ?? [];
  const lists = ids.filter(isMessages).map((id) => ({ id, items: get(id) })).filter((one) => one.items.length).sort((a, b) => b.items.length - a.items.length);
  const main = lists[0]?.items ?? [];
  const summaries = ids.filter(isSummaries).flatMap((id) => get(id).map((one) => ({ ...one, list: id })));
  const chunks = ids.filter(isChunks).flatMap((id) => get(id).map((one) => ({ ...one, list: id })));
  Object.assign(counts, { messages: main.length, otherLists: lists.slice(1).map((one) => `${one.id} ${one.items.length}`), summaries: summaries.length, chunks: chunks.length, branches: store.listBranches().length });
  const old = { messages: main.map((m) => [m.id, sha([m.participant, m.content])]), summaries: summaries.map((s) => [`${s.list} ${s.id}`, sha(s.content)]), chunks: chunks.map((c) => [`${c.list} ${c.id}`, sha(c.sourceIds), c.summaryId ?? '']) };
  if (first === 'first') writeFileSync(base, JSON.stringify(old));
  else {
    const was = JSON.parse(readFileSync(base, 'utf8'));
    for (const what of ['messages', 'summaries', 'chunks']) {
      const now = new Map(old[what].map(([id, h, summary], i) => [id, [h, i, summary]]));
      const gone = was[what].filter(([id]) => !now.has(id)), other = was[what].filter(([id, h, summary]) => now.has(id) && (now.get(id)[0] !== h || (summary && now.get(id)[2] !== summary))); // an old chunk may get its summary, not lose or change it
      let at = -1, order = 0;
      for (const [id] of was[what]) if (now.has(id)) { if (now.get(id)[1] < at) order++; at = now.get(id)[1]; }
      if (gone.length) problems.push(`${gone.length} old ${what} are missing, first ${gone[0][0]}`);
      if (other.length) problems.push(`${other.length} old ${what} have other content, first ${other[0][0]}`);
      if (order) problems.push(`${order} old ${what} stand in another order`);
    }
  }
  // The marks. A mark must be there with its whole text; in the main list a message, answer or tool result only once.
  // A fork's list holds a copy of its parent's window, so a text counts only in its own home: main, zz-fork-N or summaries.
  const known = existsSync(knownFile) ? JSON.parse(readFileSync(knownFile, 'utf8')) : [];
  const places = new Map(), cutAt = new Map(), times = new Map();
  const place = (id) => id === lists[0]?.id ? 'main' : /zz-fork-\d+/.exec(id)?.[0] ?? id;
  const put = (map, mark, name) => { if (!map.has(mark)) map.set(mark, new Set()); map.get(mark).add(name); };
  const look = (text, name) => { for (const mark of new Set(text.match(TOKEN) ?? [])) { put(text.includes(textOf(mark)) ? places : cutAt, mark, name); if (name === 'main' && text.includes(textOf(mark))) times.set(mark, (times.get(mark) ?? 0) + 1); } };
  const all = (branch) => {
    for (const id of store.listStates().map((one) => one.id).filter(isMessages)) for (const m of get(id)) look(JSON.stringify(m.content ?? m), branch ? `${branch}, ${id}` : place(id));
  };
  all();
  for (const s of summaries) look(JSON.stringify(s.content), 'summaries');
  const missing = known.filter(([mark, home]) => !places.get(mark)?.has(home));
  if (missing.length) { // where else it is, for the report only
    const back = store.currentBranch().name;
    for (const { name } of store.listBranches()) if (name !== back) { try { store.switchBranch(name); all(`branch ${name}`); } catch (e) { problems.push(`branch ${name} can't be read: ${String(e.message).slice(0, 100)}`); } }
    store.switchBranch(back);
  }
  const kinds = (marks) => { const n = {}; for (const m of marks) { const k = m.replace(/-\d+\.$/, ''); (n[k] ??= []).push(m); } return Object.entries(n).map(([k, l]) => `${l.length} ${k} (first ${l[0]})`).join(', '); };
  const twice = [...times].filter(([mark, n]) => n > 1 && /^(made-up message|answer|tool-result)/.test(mark)).map(([mark]) => mark);
  if (missing.length) problems.push(`missing: ${kinds(missing.map(([mark]) => mark))}; the first belongs in ${missing[0][1]}, whole in ${[...(places.get(missing[0][0]) ?? ['nothing'])].slice(0, 4)}, cut in ${[...(cutAt.get(missing[0][0]) ?? ['nothing'])].slice(0, 4)}`);
  if (twice.length) problems.push(`there twice: ${kinds(twice)}`);
  counts.home = {}; for (const [mark, home] of known) if (places.get(mark)?.has(home)) { const k = `${mark.replace(/-\d+\.$/, '')} in ${home.replace(/\d+/, 'N')}`; counts.home[k] = (counts.home[k] ?? 0) + 1; }
  counts.stored = [...places].filter(([mark, at]) => mark.startsWith('summary-') && at.has('summaries')).map(([mark]) => mark);
  counts.known = known.length;
  counts.results = [...places].filter(([mark, at]) => mark.startsWith('fork-result-') && at.has('main')).map(([mark]) => mark);
  const registry = join(path, 'recovery', 'dendrite-registry.json');
  counts.registry = existsSync(registry);
  counts.told = []; for (const m of main) for (const [, names] of JSON.stringify(m.content ?? m).matchAll(/the host restarted while (.*?) w(?:as|ere) still working for you/g)) counts.told.push(...[...names.matchAll(/zz-fork-(\d+)/g)].map((one) => one[1]));
  counts.mail = existsSync(registry) ? [...new Set(readFileSync(registry, 'utf8').match(/fork-result-\d+\./g) ?? [])] : [];
  const agents = ids.filter((id) => id === 'modules/subagent/state').map((id) => { try { return `${id}: ${Object.values(store.getStateJson(id)?.agents ?? {}).map((a) => `${a.name} ${a.status}`).join(', ')}`.slice(-9000); } catch { return id; } });
  counts.forks = agents;
  if (whole === 'whole') {
    const byId = new Map(summaries.map((s) => [`${s.list} ${s.id}`, s])), covered = new Set();
    for (const s of summaries) {
      if (s.level > 1) for (const id of s.sourceIds) if (!byId.has(`${s.list} ${id}`)) problems.push(`${s.id} is made of ${id}, which is gone`);
      const parent = s.parentId ?? s.mergedInto;
      if (parent && !byId.get(`${s.list} ${parent}`)?.sourceIds.includes(s.id)) problems.push(`${s.id} names parent ${parent}, which doesn't hold it`);
    }
    for (const c of ids.filter(isChunks)[0] ? get(ids.filter(isChunks)[0]) : []) for (const id of c.sourceIds) { if (covered.has(id)) problems.push(`row ${id} is in two chunks`); covered.add(id); }
  }
  store.close();
  console.log(JSON.stringify({ counts, problems: problems.slice(0, 12), more: Math.max(0, problems.length - 12) }));
  process.exit(0);
}
if (process.argv[2] === '--fill') {
  // Ten whole writes of one list, in a process of their own: a write hands its whole value back to JavaScript, and in a loop without pauses nothing frees it.
  const [, , , build, path, piece, pauses] = process.argv, { JsStore } = await load(build, '@animalabs/chronicle'), store = JsStore.open({ path });
  const old = '7'.repeat(Number(piece)), held = () => (process.memoryUsage().rss / 2 ** 30).toFixed(2), before = held();
  for (let k = 0; k < 10; k++) { store.setStateJson('zz-old-writes', old); store.sync(); if (pauses === 'yes') { Bun.gc(true); await sleep(20); } }
  process.stderr.write(`filler, pauses ${pauses}: held ${before} GB before and ${held()} GB after ten writes of ${(Number(piece) / 2 ** 30).toFixed(3)} GB; `);
  Bun.gc(true); await sleep(200); Bun.gc(true); await sleep(200);
  process.stderr.write(`${held()} GB after a rest\n`);
  store.close();
  process.exit(0);
}
if (process.argv[2] === '--make') {
  // The shape of a long-lived agent's store, from tmp-numbers/load.mjs on context-manager's tmp/load-hours, written by the released packages.
  const [, , , build, path, slot, scaleText, gibText] = process.argv, scale = Number(scaleText), gib = Number(gibText);
  const { JsStore } = await load(build, '@animalabs/chronicle'), { AutobiographicalStrategy, ContextManager } = await load(build, '@animalabs/context-manager');
  const MESSAGES = 'messages', SUMMARIES = `${slot}autobio:summaries`, CHUNKS = `${slot}autobio:chunks`, COUNTER = `${slot}autobio:counter`, n = (x) => Math.round(x * scale);
  let seed = 7;
  const rand = (k) => (seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) % k;
  const WORDS = 'the agent context cache prefix token compress memory chunk summary message query response result tool alpha beta gamma'.split(' ');
  const words = (chars) => { const w = []; for (let k = 0; k < chars;) { const x = WORDS[rand(WORDS.length)]; w.push(x); k += x.length + 1; } return w.join(' '); };
  const message = (i) => ({ participant: i % 2 ? 'agent' : 'user', timestamp: 1.7e12 + i * 60_000, content: [{ type: 'text', text: `${i % 3 ? '' : 'a — b '}m${i} ${words(200 + rand(2560))}` }] });
  const said = [];
  for (const k of ['error', 'warn', 'info']) console[k] = (...a) => { said.push(a.join(' ').slice(0, 260)); };
  const { type, ...settings } = STRATEGY;
  const open = () => ContextManager.open({ path, namespace: slot.replace(/\/$/, ''), membrane: { complete: async () => { throw new Error('no compression while the store is made'); } }, strategy: new AutobiographicalStrategy({ ...settings, hierarchical: true, autoTickOnNewMessage: false, summaryParticipant: 'agent' }) });
  (await open()).close();
  const store = JsStore.openOrCreate({ path });
  if (!store.listStates().some((one) => one.id === SUMMARIES)) throw new Error(`the maker writes other lists than the host: ${store.listStates().map((one) => one.id)} and ${SUMMARIES}`);
  // How far the maker is and what it holds, straight to the job's log: a machine that runs out of memory leaves no other trace.
  const made0 = Date.now(), meminfo = (k) => Number(readFileSync('/proc/meminfo', 'utf8').match(new RegExp(`${k}: +(\\d+)`))[1]) / 2 ** 20;
  const at = (what) => {
    const free = meminfo('MemAvailable');
    process.stderr.write(`maker, ${Math.round((Date.now() - made0) / 1000)} s: ${what}; holds ${(process.memoryUsage().rss / 2 ** 30).toFixed(2)} GB, ${free.toFixed(1)} GB available, ${meminfo('Dirty').toFixed(2)} GB not yet on disk\n`);
    if (free < 1.5) throw new Error(`the maker stops: only ${free.toFixed(1)} GB of memory available (${what})`);
  };
  let i = 0;
  const wholeAt = n(147_000), withDeltas = wholeAt + n(83_000), all = withDeltas + n(46_000);
  const add = () => store.appendToStateJsonWithIdentity(MESSAGES, message(i++), 'id', 'sequence');
  while (i < wholeAt) add();
  store.setStateJson(MESSAGES, store.getStateJson(MESSAGES));
  while (i < withDeltas) add();
  store.redactStateItems(MESSAGES, i - 1, i);
  while (i < all) add();
  store.sync();
  at(`${all} messages written`);
  const ids = store.getStateJson(MESSAGES).map((m) => m.id), summaries = [], chunks = [], row = [];
  let next = 0;
  const mint = (level, sources, range) => {
    const text = `I remember — ${next} ${words(6900)}`;
    const s = { id: `L${level}-${next++}`, level, content: text, tokens: Math.ceil(text.length / 4), sourceLevel: level - 1, sourceIds: sources, sourceRange: range, created: 1.7e12, responseContent: [{ type: 'text', text }], provenance: { stopReason: 'end_turn', requestHash: 'h'.repeat(64), model: 'mock' } };
    summaries.push(s);
    (row[level] ??= []).push(s);
    if (row[level].length < 6) return s;
    const six = row[level]; row[level] = [];
    const parent = mint(level + 1, six.map((x) => x.id), { first: six[0].sourceRange.first, last: six[5].sourceRange.last });
    for (const x of six) x.parentId = x.mergedInto = parent.id;
    return s;
  };
  for (let at = 12; at + 19 <= ids.length - 330; at += 19) { const of = ids.slice(at, at + 19), s = mint(1, of, { first: of[0], last: of[18] }); chunks.push({ id: `c-${chunks.length}`, sourceIds: of, compressed: true, summaryId: s.id }); }
  store.setStateJson(SUMMARIES, summaries); store.setStateJson(CHUNKS, chunks); store.setStateJson(COUNTER, next);
  store.sync();
  at(`${summaries.length} summaries written`);
  // The rest of the log: old whole writes of another list, which fill it as an agent's own old writes do.
  const size = () => statSync(join(path, 'records.log')).size / 2 ** 30, piece = Math.round(280e6 * scale);
  store.registerState({ id: 'zz-old-writes', strategy: 'snapshot' });
  store.close();
  for (let k = 0; size() + 10 * piece / 2 ** 30 < gib; k++) {
    const { status: how, signal } = spawnSync('bun', [me, '--fill', build, path, String(piece), k % 2 ? 'yes' : 'no'], { stdio: ['ignore', 'ignore', 'inherit'] });
    if (how !== 0) throw new Error(`the filler ended with ${signal ?? how}`);
  }
  at(`log ${size().toFixed(1)} GiB`);
  const last = JsStore.open({ path });
  last.setStateJson('zz-old-writes', 'none');
  last.close();
  at('store closed');
  const cm = await open();
  cm.presentRows([]); cm.sync();
  at('opened again');
  const seen = cm.getPresentedMessages().length, now = cm.getStore().getStateLen(CHUNKS);
  cm.close();
  for (const line of new Set(said)) console.log(`the maker heard: ${line}`);
  if (said.some((x) => /FAIL-CLOSED|repaired|released|halted/i.test(x)) || seen < 300 || now > chunks.length + 50) throw new Error(`this store is no use: ${seen} messages in the window, ${now} chunks of ${chunks.length}`);
  console.log(JSON.stringify({ messages: ids.length, summaries: summaries.length, chunks: chunks.length, logGB: Number((size() * 1.0737).toFixed(2)) }));
  process.exit(0);
}

// ---------------------------------------------------------------- the stand-in model
const base = join(resolve(option('dir')), `joint-${process.pid}`);
mkdirSync(base);
let state = Number(option('seed', '1')) * 7919;
const random = () => { state = (state + 0x6d2b79f5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
const said = (text) => console.log(`${new Date().toISOString().slice(11, 19)} ${text}`);
const until = async (what, check, limit = 60_000) => { for (const end = Date.now() + limit; Date.now() < end; await sleep(10)) { const got = await check(); if (got) return got; } throw new Error(`timed out after ${limit / 1000} s: ${what}`); };
let served = 0, answers = 0, tools = 0, tasks = 0, spoken = 0, folds = 0, forkFolds = 0, titles = 0, chats = 0, last = 0, open = 0, done = false, todo = { tools: 0, fork: false };
let known = new Map(), forks = new Map(), odd = new Set(), hook = {}, slowTool = 0;
const owner = new Map(), minted = [], trace = [];
const handed = new Set(); // fork results the model has handed over
let refused = new Map(); // forks the host didn't start, or that ended without a result, with the words the agent got
const LIMIT = Number(option('limit', '300')) * 1000;
/** What the model was asked last and what the host said: every text here is made up. */
const explain = (out) => { console.log(`--- the last requests\n${trace.slice(-28).join('\n')}\n--- the host's last words\n${readFileSync(out, 'utf8').slice(-3500)}\n---`); };
const homeOf = (mark) => mark.startsWith('summary-') ? 'summaries' : owner.get(mark) ?? 'main', learn = (mark) => { if (!mark.startsWith('fork-summary-') && !known.has(mark)) known.set(mark, homeOf(mark)); };
const model = createServer((request, response) => {
  const parts = [];
  open++;
  request.on('data', (part) => { parts.push(part); });
  request.on('end', async () => {
    const asked = JSON.parse(Buffer.concat(parts).toString()), n = ++served, text = JSON.stringify(asked.messages);
    const closing = JSON.stringify(asked.messages.at(-1)?.content ?? ''), forkFold = asked.model !== 'zz-summary' && /(?:~|Aim for about )\d+ tokens/.test(closing), fold = asked.model === 'zz-summary' || forkFold, task = [...text.matchAll(/Your intention for this stream: zz-task-(\d+)/g)].at(-1)?.[1] ?? /zz-spawned-(\d+)/.exec(JSON.stringify(asked.messages.filter((one) => one.role === 'system')))?.[1];
    const tool = (end) => { const name = asked.tools?.map((one) => one.function?.name).find((one) => one?.endsWith(end)); if (!name) { odd.add(`no tool named ${end} was offered; the tools: ${asked.tools?.map((one) => one.function?.name).join(' ').slice(0, 300)}`); if (!task) { done = true; todo = { tools: 0, fork: false }; } } return name; };
    let content, call = null;
    // The host asks for a title of the session, with no tools: not a turn, and nothing that has to stay.
    if (!fold && !task && !asked.tools?.length) { titles++; last = Date.now(); const title = { id: `r${n}`, created: 1, model: asked.model }; if (asked.stream) { response.writeHead(200, { 'content-type': 'text/event-stream' }); response.end(`data: ${JSON.stringify({ ...title, object: 'chat.completion.chunk', choices: [{ index: 0, delta: { role: 'assistant', content: 'made-up title' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`); } else { response.writeHead(200, { 'content-type': 'application/json' }); response.end(JSON.stringify({ ...title, object: 'chat.completion', choices: [{ index: 0, message: { role: 'assistant', content: 'made-up title' }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 3, total_tokens: 13 } })); } return; }
    for (const mark of text.match(TOKEN) ?? []) learn(mark);
    const look = () => { owner.set(`tool-result-${++tools}.`, task ? `zz-fork-${task}` : 'main'); return { n: tools, ...(slowTool && !task ? { ms: slowTool } : {}) }; };
    if (forkFold) { forkFolds++; content = textOf(`fork-summary-${n}.`); } else if (fold) { folds++; minted.push(`summary-${n}.`); content = textOf(`summary-${n}.`); await hook.fold?.(`summary-${n}.`); } else {
      if (task) {
        owner.set(`fork-note-${n}.`, `zz-fork-${task}`);
        const step = (forks.get(task) ?? 0) + 1; forks.set(task, step);
        content = textOf(`fork-note-${n}.`);
        if (step <= 2) call = [tool('look_up'), look()]; else if (step === 3) { call = [tool('return'), { result: textOf(`fork-result-${task}.`) }]; handed.add(`fork-result-${task}.`); }
        await hook.fork?.(step);
      } else {
        chats++;
        hook.window?.(text);
        for (const [, number, words] of text.matchAll(/\[Subagent 'zz-fork-(\d+)' failed[^\]]*\]((?:[^"\\]|\\.){0,900})/g)) refused.set(number, words.replace(/\\n/g, ' ').trim());
        content = textOf(`answer-${++answers}.`);
        if (todo.fork) { const spawned = todo.fork === 'spawn'; todo.fork = false; tasks++; call = spawned ? [tool('spawn'), { name: `zz-fork-${tasks}`, systemPrompt: `made-up subagent zz-spawned-${tasks}`, task: 'made-up work: look up twice, then return' }] : [tool('fork'), { name: `zz-fork-${tasks}`, task: `zz-task-${tasks}` }]; }
        else if (todo.tools > 0) { todo.tools--; call = [tool('look_up'), look()]; hook.tool?.(tools); }
        else done = true;
        hook.chat?.();
      }
    }
    const end4 = asked.messages.at(-1), short = (v) => (typeof v === 'string' ? v : JSON.stringify(v) ?? '').slice(0, 170).replace(/\n/g, ' ');
    trace.push(`${new Date().toISOString().slice(11, 23)} ${n} ${forkFold ? 'compression for a fork' : fold ? 'compression' : task ? `fork ${task} step ${forks.get(task)}` : 'main'} ${asked.messages.length} messages, ${asked.tools?.length ?? 0} tools, last ${end4?.role}: ${short(end4?.content).slice(0, 70)} ... ${(typeof end4?.content === 'string' ? end4.content : JSON.stringify(end4?.content) ?? '').slice(-120).replace(/\n/g, ' ')} -> ${call?.[0] ?? 'text'} ${call ? short(call[1]) : ''}`);
    const words = Math.round(text.length / 4), usage = { prompt_tokens: words, completion_tokens: 200, total_tokens: words + 200 };
    const calls = call?.[0] ? [{ index: 0, id: `call_${n}`, type: 'function', function: { name: call[0], arguments: JSON.stringify(call[1]) } }] : undefined;
    const end = calls ? 'tool_calls' : 'stop', id = { id: `r${n}`, created: 1, model: asked.model };
    if (asked.stream) {
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      const chunk = (delta, finish_reason, more = {}) => `data: ${JSON.stringify({ ...id, object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason }], ...more })}\n\n`;
      response.end(`${chunk({ role: 'assistant', content }, null)}${calls ? chunk({ tool_calls: calls }, null) : ''}${chunk({}, end, { usage })}data: [DONE]\n\n`);
    } else {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ ...id, object: 'chat.completion', choices: [{ index: 0, message: { role: 'assistant', content, ...(calls ? { tool_calls: calls } : {}) }, finish_reason: end }], usage }));
    }
    last = Date.now();
  });
  response.on('close', () => { open--; last = Date.now(); });
});
await new Promise((ready) => model.listen(0, '127.0.0.1', ready));
const recipe = join(base, 'recipe.json');
writeFileSync(recipe, JSON.stringify({ name: 'Joint test', agent: { name: 'agent', provider: 'openai-compatible', baseUrl: `http://127.0.0.1:${model.address().port}/v1`, model: 'zz-model', systemPrompt: 'made-up words', maxTokens: MAX_OUT, contextBudgetTokens: BUDGET, strategy: STRATEGY },
  mcpServers: { zz: { command: 'node', args: [join(here, 'server.mjs'), join(base, 'tool.log')] } }, modules: { subagents: true, lessons: false, retrieval: false, wake: false, workspace: false } }));

// ---------------------------------------------------------------- a real host
const running = new Set();
process.on('exit', () => { for (const child of running) child.kill('SIGKILL'); });
const status = (pid, field) => { try { return Number(new RegExp(`${field}:\\s+(\\d+)`).exec(readFileSync(`/proc/${pid}/status`, 'utf8'))[1]) / 1e6; } catch { return 0; } };
const firstSeen = new Set(), binaries = {};
function launch(build, data) {
  const out = openSync(`${data}.out`, 'a'), meter = `${data}.meter`, began = Date.now();
  const child = spawn('bun', ['--preload', join(here, 'meter.mjs'), join(hostOf(build), 'src/index.ts'), recipe, '--headless'], { cwd: base, stdio: ['ignore', out, out], env: { PATH: process.env.PATH, HOME: base, DATA_DIR: data, ZZ_METER: meter } });
  running.add(child);
  let ended = null, socket = null, highest = 0;
  const samples = [];
  const gone = new Promise((over) => child.on('exit', (code, signal) => { ended = signal ?? code; running.delete(child); over(ended); }));
  const poll = setInterval(() => { highest = Math.max(highest, status(child.pid, 'VmHWM')); samples.push([Date.now(), status(child.pid, 'VmRSS')]); }, 100);
  gone.then(() => clearInterval(poll));
  const tail = () => readFileSync(`${data}.out`, 'utf8').slice(-900);
  const alive = () => { if (ended !== null) throw new Error(`the host ended with ${ended}: ${tail()}`); };
  const answersNow = async (limit = 900_000) => {
    await until('the host answers', async () => {
      alive();
      socket = existsSync(join(data, 'ipc.sock')) ? await new Promise((over) => { const one = connect(join(data, 'ipc.sock'), () => over(one)); one.on('error', () => over(null)); }) : null;
      return socket !== null;
    }, limit);
    socket.on('data', () => {}).on('error', () => {});
    if (!firstSeen.has(build)) { firstSeen.add(build); const maps = [...new Set(readFileSync(`/proc/${child.pid}/maps`, 'utf8').match(/\/\S*\.node\b/g))].filter((f) => f.includes('chronicle')); const right = join(builds, build, 'node_modules/@animalabs/chronicle/chronicle.linux-x64-gnu.node'); if (maps.length !== 1 || maps[0] !== right) throw new Error(`${build} runs another chronicle: ${maps}`); binaries[build] = createHash('sha256').update(readFileSync(right)).digest('hex').slice(0, 12); said(`${build} runs ${right.replace(builds, '')} ${binaries[build]}`); }
    return Date.now() - began;
  };
  const say = (plan = {}) => { todo = { tools: plan.tools ?? 0, fork: plan.fork ?? false }; done = false; const mark = `made-up message-${++spoken}.`; socket.write(`${JSON.stringify({ type: 'text', content: textOf(mark) })}\n`); return mark; };
  /** One message, its tool calls, its fork if there is one, and the last answer. */
  const turn = async (plan = {}, limit = LIMIT) => {
    const at = Date.now(), mark = say(plan), task = plan.fork ? tasks + 1 : 0;
    await until(`the turn of ${mark}`, () => { alive(); return done && known.has(mark); }, limit);
    if (task) await until(`the result or the refusal of fork ${task}`, () => { alive(); return known.has(`fork-result-${task}.`) || refused.has(String(task)); }, limit);
    const took = Date.now() - at;
    await until('quiet', () => open === 0 && Date.now() - last > 150, limit);
    learn(`answer-${answers}.`); // another turn or a clean stop comes next, so it has to be kept
    return took;
  };
  const kill = async () => { child.kill('SIGKILL'); const how = await gone; socket?.destroy(); return how; };
  const stop = async () => { socket.write(`${JSON.stringify({ type: 'shutdown' })}\n`); const how = await Promise.race([gone, sleep(180_000).then(() => 'nothing after 180 s')]); if (how !== 0) await kill(); socket.destroy(); return how; };
  const pauses = (from, to = Infinity) => readFileSync(meter, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter(([at]) => at >= from && at <= to).map(([, ms]) => ms);
  return { began, out: `${data}.out`, answers: answersNow, say, turn, kill, stop, pauses, highest: () => Math.max(highest, status(child.pid, 'VmHWM')), rest: () => status(child.pid, 'VmRSS'), samples: (from) => samples.filter(([at]) => at >= from), pausesAt: (from) => readFileSync(meter, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter(([at]) => at >= from), highestSince: (from) => Math.max(0, ...samples.filter(([at]) => at >= from).map(([, x]) => x)), alive };
}
const storeOf = (data) => { const at = join(data, 'sessions'), all = readdirSync(at).filter((one) => existsSync(join(at, one, 'records.log'))); if (all.length !== 1) throw new Error(`one session expected, not ${all}`); return join(at, all[0]); };
let copies = 0;
const clone = (from, name) => { const to = join(base, `${name}-${++copies}`), { status: how, stderr } = spawnSync('cp', ['-a', '--reflink=always', from, to], { encoding: 'utf8' }); if (how !== 0) throw new Error(`cp: ${stderr}`); return to; };
const child = (...args) => { const { status: how, signal, stdout, stderr } = spawnSync('bun', [me, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', args[0] === '--make' ? 'inherit' : 'pipe'], maxBuffer: 1 << 29, timeout: 1_800_000 }); if (how !== 0) throw new Error(`${args[0]} ended with ${signal ?? how}: ${(stderr ?? '').slice(-700)} ${stdout.slice(-300)}`); return stdout.trim().split('\n'); };
const dropCaches = () => { spawnSync('sync'); const { status: how } = spawnSync('sudo', ['tee', '/proc/sys/vm/drop_caches'], { input: '3\n' }); if (how !== 0) throw new Error('the disk cache is not emptied'); };

// ---------------------------------------------------------------- one store for all
const scale = Number(option('scale', '0.02')), turns = Number(option('turns', '200')), cycles = Number(option('cycles', '1')), order = option('order', 'A,B,C').split(',');
const reset = () => { known = new Map(); forks = new Map(); refused = new Map(); slowTool = 0; odd = new Set(); hook = {}; todo = { tools: 0, fork: false }; };
const seedData = join(base, 'seed');
mkdirSync(seedData);
let host = launch('A', seedData);
await host.answers();
await host.stop();
const tiny = JSON.parse(child('--ids', 'A', storeOf(seedData)).at(-1)), slot = tiny.ids.find(isSummaries)?.replace(/autobio:summaries$/, '');
said(`an empty store of the host: ${tiny.ids.join(', ')}; branches ${tiny.branches}`);
if (slot === undefined || !tiny.ids.includes('messages')) throw new Error('the host names its lists in another way');
const made = join(base, 'made'), session = storeOf(seedData).split('/').at(-1);
mkdirSync(join(made, 'sessions'), { recursive: true });
for (const one of readdirSync(seedData)) if (!['sessions', 'ipc.sock', 'headless.pid'].includes(one)) cpSync(join(seedData, one), join(made, one), { recursive: true });
const t0 = Date.now();
said(`made: ${child('--make', 'A', join(made, 'sessions', session), slot, String(scale), option('gib', '0')).join(' | ')} in ${Math.round((Date.now() - t0) / 1000)} s`);
host = launch('A', made);
await host.answers();
await host.turn();
await host.turn({ tools: 1 });
said(`the released host works on it; stopped with ${await host.stop()}`);
const before = join(base, 'before.json'), marks = join(base, 'marks.json');
const judge = (build, data, whole = '') => { writeFileSync(marks, JSON.stringify([...known])); return JSON.parse(child('--read', build, clone(storeOf(data), 'look'), before, 'again', marks, whole).at(-1)); };
child('--read', 'A', clone(storeOf(made), 'look'), before, 'first', marks);
said(`first reading: ${JSON.stringify(judge('A', made, 'whole'))}`);
const baseKnown = [...known.keys()];
// 10: after a start the agent must see its last texts, not only have them stored.
const sees = (wrong, where) => { const lastOnes = [...known].filter(([mark, home]) => home === 'main' && /^(made-up message|answer)/.test(mark)).slice(-6).map(([mark]) => mark); hook.window = (text) => { hook.window = null; const gone = lastOnes.filter((mark) => !text.includes(textOf(mark))); if (gone.length) wrong(where, `the first request lacks ${gone.join(' ')} of the last six texts`); }; };

// ---------------------------------------------------------------- the same for every build
const middle = (l) => [...l].sort((a, b) => a - b)[l.length >> 1] ?? 0, s1 = (ms) => Number((ms / 1000).toFixed(1)), gb = (x) => Number(x.toFixed(2));
const rows = [], bad = [];
for (const build of order) {
  const row = { build, problems: [] }, moments = option('moments', 'start,chat,tool,compression,fork').split(',');
  const wrong = (where, text) => { row.problems.push(`${where}: ${text}`); said(`${build} PROBLEM ${where}: ${text}`); };
  const check = (data, where, whole) => { try { const got = judge(build, data, whole); for (const p of got.problems) wrong(where, p); if (got.more) wrong(where, `and ${got.more} more`); return got.counts; } catch (e) { wrong(where, `the store can't be read: ${e.message.slice(0, 500)}`); return null; } };
  rows.push(row);
  try {
    reset(); state = Number(option('seed', '1')) * 7919; for (const mark of baseKnown) learn(mark); // 8: the same kill times for every build
    const data = clone(made, build);
    dropCaches();
    host = launch(build, data);
    row.coldUp = s1(await host.answers());
    sees(wrong, 'cold start');
    await host.turn(); row.coldFirstAnswer = s1(Date.now() - host.began - 150);
    row.coldPause = s1(Math.max(0, ...host.pauses(host.began))); row.coldHighest = gb(host.highest());
    let how = await host.stop(); if (how !== 0) wrong('clean stop after the cold start', String(how));
    row.moreUp = []; row.morePause = [];
    for (let i = Number(option('starts', '0')); i > 0; i--) {
      host = launch(build, data);
      row.moreUp.push(s1(await host.answers())); await host.turn();
      row.morePause.push(s1(Math.max(0, ...host.pauses(host.began))));
      how = await host.stop(); if (how !== 0) wrong('clean stop after one more start', String(how));
    }

    host = launch(build, data);
    const usual = await host.answers(), up = Date.now();
    row.secondUp = s1(usual);
    sees(wrong, 'second start');
    await host.turn(); row.secondFirstAnswer = s1(Date.now() - host.began - 150);
    row.startPause = s1(Math.max(0, ...host.pauses(host.began))); row.startHighest = gb(host.highest());
    const from = Date.now(), foldsBefore = folds, forkFoldsBefore = forkFolds, mintedBefore = minted.length, took = [], every = Math.max(4, Math.floor(turns / 4));
    const log = [];
    for (let i = 1; i <= turns; i++) { const at = Date.now(), n = folds; took.push(await host.turn({ tools: i % 4, fork: i % every === 0 })); log.push({ turn: i, at, tools: i % 4, fork: i % every === 0, took: took.at(-1), folds: folds - n }); }
    await sleep(3000);
    const work = host.pauses(from);
    // Where the peak, the long pauses and the slow turns fall: [turn, tools, fork?, compressions, seconds into the turn, value].
    const during = (at, value) => { const t = log.findLast((one) => one.at <= at) ?? log[0]; return [t.turn, t.tools, t.fork, t.folds, s1(at - t.at), value]; };
    const top = [...host.samples(from)].sort((a, b) => b[1] - a[1])[0], perTurn = new Map();
    for (const [at, x] of host.samples(from)) { const t = during(at, 0)[0]; if (x > (perTurn.get(t) ?? [0, 0])[1]) perTurn.set(t, [at, x]); }
    row.topAt = top && during(top[0], gb(top[1]));
    row.topTurns = [...perTurn.values()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([at, x]) => during(at, gb(x)));
    row.longPauses = [...host.pausesAt(from)].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([at, ms]) => during(at, s1(ms)));
    row.slowTurns = log.filter((one) => one.took > 5000).map((one) => [one.turn, one.tools, one.fork, one.folds, s1(one.took)]);
    Object.assign(row, { turns, compressions: folds - foldsBefore, forkCompressions: forkFolds - forkFoldsBefore, forks: forks.size, turnMiddle: s1(middle(took)), turnSlowest: s1(Math.max(...took)), workPause: s1(Math.max(0, ...work)), pausesOver1s: work.filter((ms) => ms > 1000).length, pausedInAll: s1(work.reduce((a, b) => a + b, 0)), worked: s1(Date.now() - from), highest: gb(host.highest()), rest: gb(host.rest()) });
    // A crowd: 133 messages that arrive at once at a running agent. The framework gathers them, so this is not 133 single rows.
    await sleep(5000);
    const burst = Date.now(), restBefore = host.rest(), many = Array.from({ length: 133 }, () => host.say());
    await until('the answer to the burst', () => { host.alive(); return done && many.every((mark) => known.has(mark)); }, 900_000);
    row.burstTook = s1(Date.now() - burst);
    await until('quiet after the burst', () => open === 0 && Date.now() - last > 1000, 300_000);
    learn(`answer-${answers}.`);
    row.burstPause = s1(Math.max(0, ...host.pauses(burst))); row.burstHighest = gb(host.highestSince(burst)); row.burstRise = gb(host.highestSince(burst) - restBefore);
    how = await host.stop(); if (how !== 0) wrong('clean stop after the work', String(how));
    if (!row.compressions) wrong('premise', 'no compression came');
    row.refused = refused.size; row.refusals = [...refused].map(([n, words]) => `fork ${n}: ${words.slice(0, 420)}`);
    if (!row.forks && !row.refused) wrong('premise', 'no fork came');
    for (const [n, words] of refused) if (!/didn't start, so nothing ran/.test(words)) wrong('the work', `fork ${n} started and gave no result: ${words.slice(0, 400)}`); else if (!/exceed hard budget/.test(words)) wrong('the work', `fork ${n} was refused for another reason than its length: ${words.slice(0, 400)}`);
    if (!row.forks && option('must', '').split(',').includes(build)) wrong('the work', 'no fork started, and here one must');
    for (const mark of handed) if (forks.has(mark.match(/\d+/)[0])) learn(mark);
    row.counts = check(data, 'after the work', 'whole');
    // 3: summaries handed out, stored and shown to the model again.
    const given = minted.slice(mintedBefore), stored = new Set(row.counts?.stored ?? []);
    row.summaries = { given: given.length, stored: given.filter((mark) => stored.has(mark)).length, shown: given.filter((mark) => known.has(mark)).length };
    if (row.counts) delete row.counts.stored;
    if (row.summaries.stored < row.summaries.given) wrong('after the work', `${row.summaries.given} summaries were given, ${row.summaries.stored} are stored`);
    if (!row.summaries.shown) wrong('premise', 'no new summary was shown to the model again');
    for (const kind of ['made-up message in main', 'answer in main', 'tool-result in main', 'tool-result in zz-fork-N', 'fork-note in zz-fork-N', 'fork-result in main', 'summary in summaries']) if (!row.counts?.home[kind] && (row.forks || !kind.includes('fork'))) wrong('premise', `no ${kind} was checked`);
    // Controls: the check must notice each of these, or it proves nothing.
    const later = JSON.parse(child('--read', build, clone(storeOf(made), 'look'), before, 'again', marks, '').at(-1)).problems.join('; ');
    if (!/missing: /.test(later) || ['made-up message', 'tool-result', 'answer', 'fork-note', 'fork-result', 'summary'].some((kind) => (row.forks || !kind.includes('fork')) && !later.includes(`${kind} (first`))) wrong('control', `a store without the work was not noticed: ${later || 'no problem found'}`);
    const inMain = [...known.keys()].filter((mark) => mark.startsWith('answer-')), note = [...known.keys()].filter((mark) => mark.startsWith('fork-note-')).at(-1), before4 = Math.max(0, inMain.length - 12);
    for (const [what, rule, mark = '', home = ''] of [['message', /^1 old messages are missing/], ['summary', /^1 old summaries have other content/], ['text', /missing: 1 answer/, inMain[before4], 'main'], ...(note ? [['text', /missing: 1 fork-note/, note, homeOf(note)]] : [])]) {
      const spoiled = clone(storeOf(data), 'spoiled'); child('--spoil', build, spoiled, what, mark, home);
      const got = JSON.parse(child('--read', build, spoiled, before, 'again', marks, '').at(-1)).problems;
      if (!got.some((p) => rule.test(p))) wrong('control', `a spoiled ${what} ${mark} was not noticed: ${got.join('; ') || 'no problem found'}`);
    }
    said(`${build} ${JSON.stringify(row)}`);

    row.kills = 0;
    for (let cycle = 1; cycle <= cycles; cycle++) for (const moment of moments) {
      let landed = { round: cycle, moment };
      const where = `kill during ${moment === 'start' ? 'a start' : `a ${moment}${moment === 'tool' || moment === 'chat' ? ' call' : ''}`} (${cycle})`;
      try {
        host = launch(build, data);
        if (moment === 'start') await sleep(random() * usual * 1.2);
        else {
          await host.answers();
          // Odd rounds kill inside the thing itself, even ones right after its end, while the host stores the result.
          const inside = cycle % 2 === 1, toolLog = () => existsSync(join(base, 'tool.log')) ? readFileSync(join(base, 'tool.log'), 'utf8').split('\n') : [], sub = moment === 'fork' || moment === 'subagent', how = moment === 'subagent' ? ['at its end', 'just after', 'at work'][(cycle - 1) % 3] : moment === 'fork' ? moments.includes('subagent') ? 'at work' : ['at work', 'just after', 'at its end'][(cycle - 1) % 3] : '';
          let hit = false, killing = null, call = 0, summary = '', no = refused.size, fork = sub ? tasks + 1 : 0;
          if (moment === 'chat') hook = { chat: () => { hit = true; } };
          if (moment === 'tool') { slowTool = inside ? 5000 : 40; hook = { tool: (n) => { call ||= n; } }; }
          if (moment === 'compression') hook = { fold: (mark) => { if (hit) return; hit = true; summary = mark; if (inside) return new Promise(() => {}); } };
          // agent-framework writes the fork's end first (recovery/dendrite-ended.json), then the host "completed", then the result. The third kind of kill waits for that first write.
          const ends = join(storeOf(data), 'recovery', 'dendrite-ended.json'), file = () => { try { return statSync(ends).ino; } catch { return 0; } };
          if (sub) hook = { fork: (at) => {
            if (how === 'at work') { if (at < 2) return; hit = true; return new Promise(() => {}); } // no answer any more: the kill comes clearly before the end
            if (at !== 3 || killing) return;
            const now = () => { killing = host.kill(); hit = true; };
            if (how === 'just after') { setTimeout(now, random() * 30); return; }
            const was = file(), latest = Date.now() + LIMIT, look = () => { if (file() !== was) now(); else if (Date.now() < latest) setImmediate(look); };
            setImmediate(look);
          } };
          if (moment === 'compression') for (let i = 0; i < 60 && !hit; i++) { const at = chats; host.say({ tools: i % 3 }); await until('an answer or a compression', () => hit || (done && chats > at), 300_000); if (!hit) await sleep(40); }
          else { host.say({ tools: moment === 'tool' ? 2 : 0, fork: moment === 'subagent' ? 'spawn' : moment === 'fork' }); await until(where, () => moment === 'tool' ? hit = call > 0 && toolLog().includes(`${call} ${inside ? 'start' : 'end'}`) : hit || (sub && refused.size > no), LIMIT); }
          const turnedDown = !hit && refused.size > no;
          if (!hit && !turnedDown) wrong(where, 'the moment never came');
          if (!killing) await sleep(random() * (inside && moment === 'tool' ? 400 : 120));
          const killed = await (killing ?? host.kill());
          if (moment === 'tool' && inside && toolLog().includes(`${call} end`)) wrong(where, 'the tool had ended before the kill');
          landed = { round: cycle, moment, inside, ...(sub ? turnedDown ? { refused: true } : { how, fork, given: handed.has(`fork-result-${fork}.`), endWritten: file() !== 0 && new RegExp(`zz-fork-${fork}\\D`).test(readFileSync(ends, 'utf8')) } : {}), ...(summary ? { summary } : {}) };
          if (killed !== 'SIGKILL') wrong(where, `the host had ended by itself with ${killed}`);
        }
        hook = {}; slowTool = 0;
        const ended = moment === 'start' ? await host.kill() : 'SIGKILL';
        if (ended !== 'SIGKILL') wrong(where, `the host had ended by itself with ${ended}`);
        row.kills++;
        const left = check(data, `after a ${where}`);
        if (landed.summary) { landed.stored = left?.stored.includes(landed.summary) ?? null; if (landed.inside && landed.stored) wrong(where, 'a summary that was never given is stored'); }
        if (landed.stored) learn(landed.summary); // stored once, it has to stay
        const became = (counts) => { const mark = `fork-result-${landed.fork}.`; return { status: new RegExp(`zz-fork-${landed.fork} (\\w+)`).exec(counts?.forks.join() ?? '')?.[1] ?? 'unknown', result: counts?.results.includes(mark) ? 'in main' : counts?.mail.includes(mark) ? 'held as mail' : 'nowhere' }; };
        if (landed.fork) landed.rightAfter = became(left);
        const mintedBeforeStart = minted.length;
        (row.landed ??= []).push(landed);
        host = launch(build, data);
        const again = await host.answers();
        if (again > usual * 4 + 15_000) wrong(`start after a ${where}`, `took ${s1(again)} s, usual ${s1(usual)} s`);
        sees(wrong, `start after a ${where}`);
        await host.turn();
        await host.turn({ tools: 1 });
        const stopped = await host.stop(); if (stopped !== 0) wrong(`clean stop after a ${where}`, String(stopped));
        row.afterKills = check(data, `after a ${where}, a start, a turn and a clean stop`, 'whole');
        const late = row.afterKills ? minted.slice(mintedBeforeStart).filter((mark) => !row.afterKills.stored.includes(mark)) : [];
        if (late.length) wrong(`after a ${where}, a start, a turn and a clean stop`, `${late.length} summaries given since that start are not stored, first ${late[0]}`);
        if (landed.fork) {
          landed.atLast = became(row.afterKills); landed.shown = known.has(`fork-result-${landed.fork}.`);
          const told = row.afterKills?.told.includes(String(landed.fork)), { result } = landed.atLast;
          landed.outcome = result === 'in main' ? 'result arrived' : result === 'held as mail' ? 'result held, not delivered' : `${landed.given ? 'result lost' : 'ended before its result'}, agent ${told ? 'told' : 'NOT told'}`;
          if (!row.afterKills?.registry) wrong('premise', 'the registry of the agents is not where the test looks');
          // At its end the kill is aimed at a gap known from the code: counted on its own, not as a problem of this build.
          if (landed.how !== 'at its end' && /NOT told|not delivered/.test(landed.outcome)) wrong(where, `${moment} ${landed.fork}: ${landed.outcome}: ${JSON.stringify(landed)}`);
        }
        if (row.afterKills) delete row.afterKills.stored;
      } catch (e) { hook = {}; slowTool = 0; await host.kill(); wrong(where, `the host doesn't start or work: ${e.message.slice(0, 700)}`); explain(host.out); }
    }
    row.killsInForks = (row.landed ?? []).filter((one) => one.moment === 'fork' && !one.refused).length;
    row.forkKills = {}; for (const one of row.landed ?? []) if (one.fork) { const k = `${one.moment === 'subagent' ? 'subagent ' : ''}${one.how}: ${one.outcome ?? 'the host did not come back'}`; row.forkKills[k] = (row.forkKills[k] ?? 0) + 1; }
    row.killsInSubagents = (row.landed ?? []).filter((one) => one.moment === 'subagent' && !one.refused).length;
    if (cycles && moments.includes('subagent') && !row.killsInSubagents) wrong('premise', 'no kill landed in a subagent');
    row.titles = titles; if (build === 'C' && binaries.B && binaries.B === binaries.C) wrong('premise', 'C runs the same chronicle as B'); if (build === 'C' && binaries.D && binaries.D === binaries.C) wrong('premise', 'C runs the same chronicle as D');
    if (cycles && moments.includes('fork') && row.forks && !row.killsInForks) wrong('premise', 'no kill landed in a fork');
    for (const one of odd) wrong('premise', one);
  } catch (e) { await host.kill(); wrong('the run', e.message.slice(0, 900)); explain(host.out); }
  row.everything = row.problems.length ? 'NO' : row.forks ? 'yes' : 'yes, but no fork could start';
  console.log(`ROW ${JSON.stringify({ scale, seed: option('seed', '1'), order: order.join(''), ...row })}`);
}
const cols = [['build', 'build'], ['cold start, answers after, s', 'coldUp'], ['first answer, s', 'coldFirstAnswer'], ['second start, s', 'secondUp'], ['first answer, s', 'secondFirstAnswer'], ['highest memory at the start, GB', 'startHighest'], ['highest in all, GB', 'highest'], ['longest pause at the start, s', 'startPause'], ['longest pause at work, s', 'workPause'], ['a turn, middle, s', 'turnMiddle'], ['133 messages arriving at once: longest pause, s', 'burstPause'], ['memory then, GB', 'burstHighest'], ['compressions', 'compressions'], ['forks that ran', 'forks'], ['forks refused at work', 'refused'], ['kills', 'kills'], ['of them in a fork', 'killsInForks'], ['everything still there', 'everything']];
if (binaries.B && binaries.C && binaries.B === binaries.C) { console.log('C: runs the same chronicle as B'); process.exitCode = 1; }
const table = [`| ${cols.map(([t]) => t).join(' | ')} |`, `|${cols.map(() => '---|').join('')}`, ...rows.map((r) => `| ${cols.map(([, k]) => r[k] ?? '-').join(' | ')} |`)].join('\n');
console.log(table);
const LOST = 'result lost, agent NOT told', lost = (r, how) => Object.entries(r?.forkKills ?? {}).reduce((sum, [k, x]) => sum + (k.endsWith(`${how}: ${LOST}`) ? x : 0), 0), gapInA = lost(rows.find((r) => r.build === 'A'), 'at its end');
for (const r of rows) if (r.build !== 'A' && lost(r, 'just after')) r.problems.push(gapInA ? `(about the lost result above: the released build loses it too when killed as the run ends, ${gapInA} times here, so this is most likely the gap that main has too)` : '(about the lost result above: the released build did not show the same loss here, so the joined PRs are not ruled out)');
for (const r of rows) { for (const p of r.problems) console.log(`${r.build}: ${p}`); for (const p of r.refusals ?? []) console.log(`${r.build} refused ${p}`); }
if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, `${table}\n\n${rows.map((r) => `- ${r.build}, forks killed: ${JSON.stringify(r.forkKills ?? {})}`).join('\n')}\n${rows.flatMap((r) => [...r.problems.map((p) => `- ${r.build}: ${p}`), ...(r.refusals ?? []).map((p) => `- ${r.build} refused ${p}`)]).join('\n')}\n\nSIGKILL keeps what the system already has: this says nothing about a power cut. A fork's own summaries are not checked.\n`);
console.log('SIGKILL keeps what the system already has: this says nothing about a power cut.');
process.exit(process.exitCode || rows.some((r) => r.problems.length) ? 1 : 0);
