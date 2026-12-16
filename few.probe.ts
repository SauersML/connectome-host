// A resident with a long made-up history, some of whose rows the summarizing model always refuses: which pieces stay raw, does it still answer, and what gets it out? One case per process, set by env.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentFramework } from '@animalabs/agent-framework';
import { Membrane, NativeFormatter } from '@animalabs/membrane';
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
const MARK = 'zebrafinch';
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
    asked++; await sleep(20);
    if (isRefused(request)) { refused++; return reply(request, [], 'refusal'); }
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
const events: Record<string, number> = {};
async function boot(settings: any) {
  const recipe = validateRecipe({ ...structuredClone(DEFAULT_RECIPE), agent: { ...structuredClone(DEFAULT_RECIPE.agent), contextBudgetTokens: BUDGET, strategy: { type: 'autobiographical', ...settings } } } as any);
  framework = await AgentFramework.create({
    storePath, membrane: new Membrane(adapter as any, { formatter: new NativeFormatter() }),
    agents: [buildFrameworkAgentConfig(recipe, 'agent', MODEL, buildFrameworkStrategy(recipe, MODEL, 'UTC'))], modules: [new TuiModule() as any],
  } as any);
  cm = framework.getAgent('agent').getContextManager();
  framework.onTrace((e: any) => { events[e.type] = (events[e.type] ?? 0) + 1; if (e.type === 'inference:held' || e.type === 'inference:failed') lastRefusal = String(e.error ?? '').slice(0, 260); });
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
  const isBad = EVERY > 0 && i % EVERY === EVERY - 1, body = `row ${i}${isBad ? ` ${MARK}` : ''} ${'some words we said that day '.repeat(148)}`;
  if (isBad) bad++;
  if (isBad && KIND === 'tool') {
    cm.addMessage('agent', [{ type: 'tool_use', id: `t${i}`, name: 'look', input: { what: `number ${i}` } }]);
    cm.addMessage('user', [{ type: 'tool_result', toolUseId: `t${i}`, content: body }]);
  } else cm.addMessage(i % 2 ? 'agent' : 'user', [{ type: 'text', text: body }]);
}
framework.start(); await sleep(500); await stop();
await boot(SETTINGS); framework.start();
say(`=== ${CASE}: ${ROWS} rows, ${bad} refused (${KIND}, ${MODE}), budget ${BUDGET}, settings ${JSON.stringify(SETTINGS)}`);
const took = await quiet(240);
say(`  summaries first: ${took} s, asked ${asked}, refused ${refused}, pieces set aside ${inQuarantine()}`);
let ok = await watch('first message', 40, 'are you there?');
if (ok) ok = await watch('second message', 30, 'and now?');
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
const abandoned = log.filter((x) => x.includes('split-stitch abandoned')), stitched = log.filter((x) => x.includes('split-stitch fold stitched'));
if (abandoned.length + stitched.length > 0) say(`  splits given up ${abandoned.length}, stitched ${stitched.length}; e.g. ${(abandoned[0] ?? stitched[0]!).slice(0, 200)}`);
print(out.join('\n'));
process.exit(0);
