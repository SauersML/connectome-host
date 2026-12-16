// A resident with a long made-up history, some of whose rows the summarizing model always refuses: which pieces stay raw, does it still answer, and what gets it out? One case per process, set by env.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentFramework } from '@animalabs/agent-framework';
import { Membrane, NativeFormatter, rateLimitError } from '@animalabs/membrane';
import { DEFAULT_RECIPE, validateRecipe } from './src/recipe.js';
import { buildFrameworkStrategy } from './src/framework-strategy.js';
import { buildFrameworkAgentConfig } from './src/framework-agent-config.js';
import { TuiModule } from './src/modules/tui-module.js';

const env = process.env, CASE = env.CASE ?? 'case';
const MODEL = 'claude-opus-4-6', OTHER = 'claude-sonnet-4-6', BUDGET = Number(env.BUDGET ?? 200_000), ROWS = Number(env.ROWS ?? 500);
const EVERY = Number(env.EVERY ?? 0); // one refused row in this many; 0: none, 1: all
const KIND = env.KIND ?? 'text'; // text | tool: what a refused row is
const MODE = env.MODE ?? 'anywhere'; // anywhere: refused if a refused row is anywhere in the request; target: only if it is in the piece itself
const SETTINGS = JSON.parse(env.SETTINGS ?? '{}'), THEN = JSON.parse(env.THEN ?? 'null'); // THEN: settings for a restart once it is silent
const BAD_N = Number(env.BAD_N ?? 0); // this many refused rows, spread evenly, each in a piece of its own
const EXTRA = JSON.parse(env.EXTRA ?? '{}'); // strategy options the host has no recipe key for: overBudgetElideOldest, compressionSplitToolRoundPlaceholder
const MAX_TOKENS = Number(env.MAX_TOKENS ?? 32_000), LATENCY = Number(env.LATENCY ?? 20);
const QUOTA_MIN = Number(env.QUOTA_MIN ?? 0); // summaries fail over quota for this many minutes
const MARK = 'zebrafinch', ROW_REP = Number(env.ROW_REP ?? 148), TAIL_ROWS = Number(env.TAIL_ROWS ?? 0), FOLLOW = Number(env.FOLLOW ?? 0);
let byOther = 0, byOwn = 0, quotaUntil = 0, firstAskAfter = 0, askedAfter = 0;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
let willing = false, asked = 0, refused = 0, sent = 0, last = '';
const isRefused = (request: any): boolean => {
  if (willing || (request.model ?? request.config?.model) === OTHER) return false;
  const text = JSON.stringify(request.messages);
  if (MODE === 'anywhere') return text.includes(MARK);
  const rows = [...text.matchAll(/row (\d+)( zebrafinch)?/g)].map((m) => [Number(m[1]), !!m[2]] as const);
  const newest = Math.max(-1, ...rows.map(([n]) => n));
  return rows.some(([n, bad]) => bad && n > newest - 4);
};
const reply = (request: any, content: any, stopReason: string) => ({ content, stopReason, usage: { inputTokens: 1, outputTokens: 1 }, model: request.model ?? request.config?.model ?? MODEL, rawRequest: request, raw: {} });
const adapter = {
  name: 'probe', supportsModel: () => true,
  async complete(request: any) {
    asked++; await sleep(LATENCY);
    if (Date.now() < quotaUntil) { refused++; throw rateLimitError('429 quota exceeded for this model'); }
    if (quotaUntil > 0) { firstAskAfter ||= Date.now(); askedAfter++; }
    if (isRefused(request)) { refused++; return reply(request, [], 'refusal'); }
    if ((request.model ?? request.config?.model) === OTHER) byOther++; else byOwn++;
    return reply(request, [{ type: 'text', text: 'We talked about many things.' }], 'end_turn');
  },
  async stream(request: any, callbacks: any) {
    sent++; last = JSON.stringify(request.messages);
    callbacks?.onChunk?.('here I am');
    return reply(request, [{ type: 'text', text: 'here I am' }], 'end_turn');
  },
};
const log: string[] = [], out: string[] = [];
const print = console.log.bind(console);
for (const level of ['error', 'warn', 'log'] as const) console[level] = (...args: unknown[]) => { log.push(args.map(String).join(' ')); };
const say = (line: string) => out.push(line);

const storePath = join(mkdtempSync(join(tmpdir(), 'few-')), 'store');
let framework: any, cm: any, lastRefusal = '';
const trail: string[] = [], alerts: string[] = [], began = Date.now();
const events: Record<string, number> = {};
async function boot(settings: any) {
  const recipe = validateRecipe({ ...structuredClone(DEFAULT_RECIPE), agent: { ...structuredClone(DEFAULT_RECIPE.agent), contextBudgetTokens: BUDGET, maxTokens: MAX_TOKENS, strategy: { type: 'autobiographical', ...settings } } } as any);
  const strategy = buildFrameworkStrategy(recipe, MODEL, 'UTC') as any;
  Object.assign(strategy.config, EXTRA);
  framework = await AgentFramework.create({
    storePath, membrane: new Membrane(adapter as any, { formatter: new NativeFormatter() }),
    agents: [buildFrameworkAgentConfig(recipe, 'agent', MODEL, strategy)], modules: [new TuiModule() as any],
  } as any);
  cm = framework.getAgent('agent').getContextManager();
  const look = (agent: any) => { try {
    return `pending ${framework.compressionPending(agent)}, progress ${framework.compressionProgressOf(agent)}, settings ${JSON.stringify(agent.contextSettingsChanges())}, managerCalls ${framework.budgetHolds?.get('agent')?.managerCalls ?? '-'}, queue ${cm.strategy?.compressionQueue?.length}`;
  } catch (e: any) { return `unreadable: ${e.message}`; } };
  for (const name of ['holdForBudgetRefusal', 'releaseBudgetHold']) {
    if (typeof framework[name] !== 'function') { say(`NO ${name} in this version`); continue; }
    const was = framework[name].bind(framework);
    framework[name] = (...args: any[]) => {
      const agent = framework.getAgent('agent'), before = look(agent), result = was(...args);
      trail.push(`${((Date.now() - began) / 1000).toFixed(1)} s ${name === 'releaseBudgetHold' ? 'RELEASE' : `REFUSED, held ${result}`}: before {${before}} after {${look(agent)}}`);
      return result;
    };
  }
  framework.onTrace((e: any) => {
    if (/alert/.test(e.type) && alerts.length < 10) alerts.push(`${((Date.now() - began) / 1000).toFixed(0)} s ${e.kind}: ${String(e.message).slice(0, 330)}`); events[e.type] = (events[e.type] ?? 0) + 1; if (e.type === 'inference:held' || e.type === 'inference:failed') lastRefusal = String(e.error ?? '').slice(0, 260); });
}
const stop = () => Promise.race([framework.stop().catch((e: any) => say(`stop failed: ${e.message}`)), sleep(10_000)]);
const inQuarantine = () => cm.strategy?.compressionRefusalQuarantine?.size ?? '?';
const send = (text: string) => framework.pushEvent({ type: 'external-message', source: 'cli', content: text, metadata: {}, triggerInference: true });
async function quiet(most: number) { // until the model has not been asked for 8 s
  const from = Date.now(); let n = asked, since = Date.now();
  while (Date.now() - from < most * 1000 && Date.now() - since < 8_000) { await sleep(200); if (asked !== n) { n = asked; since = Date.now(); } }
  return ((Date.now() - from) / 1000).toFixed(0);
}
async function watch(label: string, seconds: number, text?: string): Promise<boolean> {
  const was = { asked, refused, sent, held: events['inference:held'] ?? 0 }, from = Date.now();
  if (text) send(text);
  while (Date.now() - from < seconds * 1000 && sent === was.sent) await sleep(100);
  const ok = sent > was.sent;
  say(`  ${label}: ${ok ? `ANSWERED after ${((Date.now() - from) / 1000).toFixed(1)} s` : `SILENT for ${seconds} s`}; summaries asked ${asked - was.asked}, refused ${refused - was.refused}; holds ${(events['inference:held'] ?? 0) - was.held}; pieces set aside ${inQuarantine()}`);
  if (ok) {
    const rows = new Set([...last.matchAll(/row (\d+)/g)].map((m) => m[1])).size, bad = new Set([...last.matchAll(/row (\d+) zebrafinch/g)].map((m) => m[1])).size;
    say(`    the request it answered from: ${rows} of ${ROWS} rows in full, ${bad} of them refused ones, ${last.split('was not summarized in this entry').length - 1} placeholders, about ${Math.round(last.length / 4 / 1000)}k tokens`);
  } else say(`    ${lastRefusal}`);
  return ok;
}

await boot(SETTINGS);
let bad = 0;
for (let i = 0; i < ROWS; i++) {
  const gap = BAD_N > 0 ? Math.floor((ROWS - (TAIL_ROWS || (BUDGET > 100_000 ? 70 : 30))) / BAD_N) : 0;
  const isBad = BAD_N > 0 ? i % gap === (TAIL_ROWS ? 40 : 5) && i < gap * BAD_N : EVERY > 0 && i % EVERY === EVERY - 1, body = `row ${i}${isBad ? ` ${MARK}` : ''} ${'some words we said that day '.repeat(ROW_REP)}`;
  if (isBad) bad++;
  if (isBad && KIND === 'tool') {
    cm.addMessage('agent', [{ type: 'tool_use', id: `t${i}`, name: 'look', input: { what: `number ${i}` } }]);
    cm.addMessage('user', [{ type: 'tool_result', toolUseId: `t${i}`, content: body }]);
  } else cm.addMessage(i % 2 ? 'agent' : 'user', [{ type: 'text', text: body }]);
}
framework.start(); await sleep(500); await stop();
await boot(SETTINGS); framework.start();
say(`=== ${CASE}: ${ROWS} rows, ${bad} refused (${KIND}, ${MODE}), budget ${BUDGET}, settings ${JSON.stringify(SETTINGS)} ${JSON.stringify(EXTRA)}, answer reserve ${MAX_TOKENS}`);
if (QUOTA_MIN > 0) {
  quotaUntil = Date.now() + QUOTA_MIN * 60_000;
  await watch('message while summaries fail over quota', QUOTA_MIN * 30, 'are you there?');
  await watch('second message, quota still out', Math.max(1, (quotaUntil - Date.now()) / 1000), 'hello?');
  const ok = await watch('quota is back, nothing sent', 900);
  say(`  after the quota came back: first summary asked after ${firstAskAfter ? ((firstAskAfter - quotaUntil) / 1000).toFixed(0) : 'never'} s, asked ${askedAfter}, pieces set aside ${inQuarantine()}`);
  if (!ok) await watch('one more message', 120, 'and now?');
} else if (env.AT_ONCE === '1') {
  const from = asked;
  const ok = await watch('message at once, while the pieces are still open', 300, 'are you there?');
  say(`  summaries asked until then ${asked - from}, at ${LATENCY} ms each`);
  if (ok) await watch('second message', 60, 'and now?');
} else {
const took = await quiet(240);
say(`  summaries first: ${took} s, asked ${asked}, refused ${refused}, pieces set aside ${inQuarantine()}`);
let ok = await watch('first message', 40, 'are you there?');
if (ok) ok = await watch('second message', 30, 'and now?');
if (ok && FOLLOW > 0) {
  let n = 0, longest = 0;
  for (; n < FOLLOW; n++) {
    const was = sent, from = Date.now();
    send(`message ${n} ${'some words we said that day '.repeat(ROW_REP)}`);
    while (sent === was && Date.now() - from < 45_000) await sleep(50);
    if (sent === was) break;
    longest = Math.max(longest, Date.now() - from);
  }
  ok = n === FOLLOW;
  say(`  then ${n} of ${FOLLOW} further messages answered, the slowest after ${(longest / 1000).toFixed(1)} s${ok ? '' : ` ; SILENT for 45 s at the next one: ${lastRefusal}`}`);
}
if (!ok) {
  if (THEN) {
    await stop(); await boot(THEN); framework.start();
    say(`  restarted with ${JSON.stringify(THEN)}: quiet after ${await quiet(240)} s, pieces set aside ${inQuarantine()}`);
    await watch('message after that', 60, 'and now?');
  } else {
    await cm.strategy.clearCompressionRefusalQuarantine();
    if (!await watch('cleared by hand, the model still refuses, no new message', 60)) {
      willing = true;
      if (!await watch('the model no longer refuses, nothing cleared', 30)) {
        await cm.strategy.clearCompressionRefusalQuarantine();
        await watch('cleared by hand, the model no longer refuses, no new message', 90);
      }
    }
  }
}
}
const abandoned = log.filter((x) => x.includes('split-stitch abandoned')), stitched = log.filter((x) => x.includes('split-stitch fold stitched'));
if (abandoned.length + stitched.length > 0) say(`  splits given up ${abandoned.length}, stitched ${stitched.length}; e.g. ${(abandoned[0] ?? stitched[0]!).slice(0, 200)}`);
const cuts = log.filter((x) => x.includes('[over-budget-elide]'));
if (cuts.length > 0) say(`  LEFT OUT in ${cuts.length} compiles, the last: ${cuts.at(-1)!.slice(0, 220)}`);
say(`  events: ${Object.entries(events).filter(([k]) => /^inference:|alert/.test(k)).map(([k, n]) => `${k} ${n}`).join(', ')}`);
for (const alert of alerts) say(`  ALERT ${alert}`);
say(`  refusals and releases ${trail.length}`);
for (const line of trail.length > 8 ? [...trail.slice(0, 6), '...', ...trail.slice(-2)] : trail) say(`    ${line}`);
for (const [word, n] of [['compression quarantine', 1], ['paus', 2], ['turn waiting', 1]] as const) for (const line of log.filter((x) => x.includes(word)).slice(0, n)) say(`  LOG ${line.replace(/\s+/g, ' ').slice(0, 300)}`);
say(`  summaries or parts of them written by the agent's own model ${byOwn}, by the other model ${byOther}`);
const note = last.indexOf('was not summarized in this entry');
if (note >= 0) say(`  PLACEHOLDER as the agent sees it: ${last.slice(Math.max(0, note - 220), note + 110)}`);
try { const kept = cm.getAllMessages().filter((m: any) => JSON.stringify(m.content).includes(MARK)).length; say(`  refused rows still whole in the store: ${kept} of ${bad}`); } catch (e: any) { say(`  store not read: ${e.message}`); }
print(out.join('\n'));
process.exit(0);
