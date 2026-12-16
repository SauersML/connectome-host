// A resident with the host's own settings, over its budget, whose summarizing model refuses every piece: does it compile again and again, does it ask the model again, does it answer, and what ends it?
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AgentFramework } from '@animalabs/agent-framework';
import { Membrane, NativeFormatter } from '@animalabs/membrane';
import { DEFAULT_RECIPE, validateRecipe } from './src/recipe.js';
import { buildFrameworkStrategy } from './src/framework-strategy.js';
import { buildFrameworkAgentConfig } from './src/framework-agent-config.js';
import { TuiModule } from './src/modules/tui-module.js';

const MODEL = 'claude-opus-4-6', BUDGET = Number(process.env.BUDGET ?? 60_000), OVER = Number(process.env.OVER ?? 1.6);
const REFUSE = process.env.REFUSE ?? 'all'; // all | none
const S = Number(process.env.SPEED ?? 1); // shortens every phase
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
let refusing = REFUSE === 'all', asked = 0, refused = 0, answers = 0;
const adapter = {
  name: 'probe',
  supportsModel: () => true,
  reply(request: any, content: any, stopReason: string) {
    return { content, stopReason, usage: { inputTokens: 1, outputTokens: 1 }, model: request.model, rawRequest: request, raw: {} };
  },
  async complete(request: any) {
    asked++;
    await sleep(300);
    if (refusing) { refused++; return this.reply(request, [], 'refusal'); }
    return this.reply(request, [{ type: 'text', text: 'We talked about many things.' }], 'end_turn');
  },
  async stream(request: any, callbacks: any) {
    answers++;
    callbacks?.onChunk?.('here I am');
    return this.reply(request, [{ type: 'text', text: 'here I am' }], 'end_turn');
  },
};

const log: string[] = [];
for (const level of ['error', 'warn', 'log'] as const) {
  const was = console[level].bind(console);
  console[level] = (...args: unknown[]) => { const line = args.map(String).join(' '); if (line.startsWith('LOOP ')) was(line.slice(5)); else log.push(line); };
}
const say = (line: string) => console.log(`LOOP ${line}`);

const recipe = validateRecipe({ ...structuredClone(DEFAULT_RECIPE), agent: { ...structuredClone(DEFAULT_RECIPE.agent), contextBudgetTokens: BUDGET } });
const storePath = join(mkdtempSync(join(tmpdir(), 'loop-')), 'store');
const pieceLog = join(storePath, '..', 'compression.jsonl');
process.env.CONTEXT_MANAGER_COMPRESSION_LOG = pieceLog;
let framework: any, cm: any, compiles = 0, compileMs = 0;
const events: Record<string, number> = {}, alerts: string[] = [];
async function boot() {
  framework = await AgentFramework.create({
    storePath,
    membrane: new Membrane(adapter as any, { formatter: new NativeFormatter() }),
    agents: [buildFrameworkAgentConfig(recipe, 'agent', MODEL, buildFrameworkStrategy(recipe, MODEL, 'UTC'))],
    modules: [new TuiModule() as any],
  } as any);
  cm = framework.getAgent('agent').getContextManager();
  const compile = cm.compile.bind(cm);
  cm.compile = async (...args: any[]) => { const from = performance.now(); compiles++; try { return await compile(...args); } finally { compileMs += performance.now() - from; } };
  framework.onTrace((e: any) => {
    events[e.type] = (events[e.type] ?? 0) + 1;
    if (/alert/.test(e.type) && alerts.length < 12) alerts.push(JSON.stringify(e).slice(0, 700));
  });
}
const kb = () => Number(execFileSync('du', ['-sk', storePath]).toString().split('\t')[0]);
const state = () => { const s = cm.strategy; return `ready ${cm.isReady()}, in quarantine ${s?.compressionRefusalQuarantine?.size}, in queue ${s?.compressionQueue?.length}`; };
const send = (text: string) => framework.pushEvent({ type: 'external-message', source: 'cli', content: text, metadata: {}, triggerInference: true });

async function watch(label: string, seconds: number, text?: string) {
  const s = seconds * S, before = { events: { ...events }, asked, refused, answers, compiles, compileMs, log: log.length, cpu: process.cpuUsage(), kb: kb() };
  if (text) send(text);
  const from = Date.now();
  let answeredAfter: number | undefined, half: number | undefined, halfAsked = 0;
  while (Date.now() - from < s * 1000) {
    await sleep(100);
    if (answeredAfter === undefined && answers > before.answers) answeredAfter = Date.now() - from;
    if (half === undefined && Date.now() - from > s * 500) { half = compiles; halfAsked = asked; }
  }
  const cpu = process.cpuUsage(before.cpu), minutes = s / 60, per = (n: number) => (n / minutes).toFixed(1);
  const moved = Object.entries(events).map(([k, v]) => [k, v - (before.events[k] ?? 0)] as const).filter(([k, v]) => v > 0 && /^inference:|alert/.test(k)).map(([k, v]) => `${k.replace('inference:', '')} ${v}`).join(', ');
  say(`${label} (${s.toFixed(0)} s${text ? ', one message sent at its start' : ', nothing sent'})`);
  say(`  answer to the person: ${answeredAfter === undefined ? 'NONE' : `after ${(answeredAfter / 1000).toFixed(1)} s`}; model calls for answers ${answers - before.answers}`);
  say(`  compiles ${compiles - before.compiles} (${per(compiles - before.compiles)} a minute, ${compiles - half!} of them in the second half), ${compiles > before.compiles ? ((compileMs - before.compileMs) / (compiles - before.compiles)).toFixed(0) : 0} ms each`);
  say(`  summaries asked of the model ${asked - before.asked}, refused ${refused - before.refused}, asked in the second half ${asked - halfAsked}`);
  say(`  CPU ${((cpu.user + cpu.system) / 1000 / (s * 10)).toFixed(1)}% of one core; store ${kb() - before.kb} KB bigger; log ${log.length - before.log} lines`);
  say(`  ${state()}; events: ${moved || 'none'}`);
}

await boot();
const rows = Math.ceil(BUDGET * OVER / 1_000);
for (let i = 0; i < rows; i++) cm.addMessage(i % 2 ? 'agent' : 'user', [{ type: 'text', text: `row ${i} ${'some words we said that day '.repeat(148)}` }]);
framework.start(); await sleep(1_000); await framework.stop(); // the history is an earlier session's
await boot(); framework.start();
say(`=== ${process.env.WHICH}, budget ${BUDGET}, ${rows} rows of about 1,000 tokens, summaries: ${REFUSE === 'all' ? 'every one refused' : 'all given (control)'}`);
await watch('start', 45);
await watch('first message', 180, 'are you there?');
await watch('second message', 120, 'hello?');
await Promise.race([framework.stop().catch((e: any) => say(`stop failed: ${e.message}`)), sleep(10_000)]);
await boot(); framework.start();
await watch('after a restart', 60);
await watch('after the restart, third message', 90, 'and now?');
refusing = false;
await watch('the model gives summaries again, fourth message', 90, 'and now?');
if (REFUSE === 'all') { try { await cm.strategy.clearCompressionRefusalQuarantine(); } catch (e: any) { say(`clearing by hand failed: ${e.message}`); } await watch('the refused pieces cleared by hand, nothing else', 90); }
if (REFUSE === 'none' && answers === 0) { say('INVALID: the control never answered'); process.exit(1); }
say('alerts:'); for (const alert of alerts) say(`  ${alert}`);
const kinds = new Map<string, number>();
for (const line of log) { const kind = line.replace(/\d+/g, 'N').slice(0, 150); kinds.set(kind, (kinds.get(kind) ?? 0) + 1); }
say('log lines, most frequent kinds:'); for (const [kind, n] of [...kinds].sort((a, b) => b[1] - a[1]).slice(0, 8)) say(`  ${n}x ${kind}`);
say('one whole line of each repeating kind:');
for (const word of ['[budget-hold]', 'quarantine skipped', 'inference-failed', 'inference failed']) { const line = log.find((x) => x.includes(word)); if (line) say(`  ${line.replace(/\s+/g, ' ').slice(0, 420)}`); }
const pieces = (existsSync(pieceLog) ? readFileSync(pieceLog, 'utf8') : '').split('\n').filter(Boolean).map((line) => JSON.parse(line));
const byEvent = new Map<string, number>(), skips = new Map<string, number[]>();
for (const p of pieces) {
  const event = p.event ?? 'model call'; byEvent.set(event, (byEvent.get(event) ?? 0) + 1);
  if (event === 'compression:quarantine-skipped') { const key = p.metadata.quarantine_key; skips.set(key, [...(skips.get(key) ?? []), p.timestamp]); }
}
say(`context-manager's own record: ${[...byEvent].map(([k, n]) => `${k} ${n}`).join(', ') || 'empty'}`);
const most = [...skips.values()].sort((a, b) => b.length - a.length);
say(`pieces skipped: ${most.length}; the most for one piece ${most[0]?.length ?? 0} times in ${most[0] ? ((most[0].at(-1)! - most[0][0]) / 1000).toFixed(0) : 0} s`);
process.exit(0);
