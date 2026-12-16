// Starts the real host against a local stand-in for the provider, takes the stand-in away and gives it back.
// Part 1: the name isn't found, over 12 minutes, a second message meanwhile; then the connection is refused, and the
// host is stopped and started in the middle of it. Part 2: a message in the middle of a ten-minute gap.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createConnection, type Socket } from 'node:net';
import { join, resolve } from 'node:path';

const NAME = 'provider.stand-in.test';
const PORT = 18080;
const dir = '/tmp/outage';
const data = join(dir, 'data');
mkdirSync(data, { recursive: true });
const hosts = readFileSync('/etc/hosts', 'utf8');
function resolvable(on: boolean) {
  writeFileSync(join(dir, 'hosts'), on ? `${hosts}\n127.0.0.1 ${NAME}\n` : hosts);
  if (spawnSync('sudo', ['cp', join(dir, 'hosts'), '/etc/hosts']).status !== 0) throw new Error('could not write /etc/hosts');
}

const requests: { at: number; body: string }[] = [];
let others = 0;   // the host's own calls that aren't a turn's, such as keepalive
let server: ReturnType<typeof Bun.serve> | undefined;
function provider(on: boolean) {
  if (!on) { server?.stop(true); server = undefined; return; }
  server = Bun.serve({
    hostname: '127.0.0.1', port: PORT,
    async fetch(request) {
      if (new URL(request.url).pathname !== '/v1/messages') return Response.json({ type: 'error', error: { type: 'not_found_error', message: 'none here' } }, { status: 404 });
      const body = await request.text();
      if (JSON.parse(body).stream) requests.push({ at: Date.now(), body });
      else others++;
      const usage = { input_tokens: 10, output_tokens: 3 };
      const message = { id: `msg_${requests.length}`, type: 'message', role: 'assistant', model: JSON.parse(body).model, content: [], stop_reason: null, stop_sequence: null, usage };
      if (!JSON.parse(body).stream) return Response.json({ ...message, content: [{ type: 'text', text: `answer ${requests.length}` }], stop_reason: 'end_turn' });
      const events = [
        { type: 'message_start', message },
        { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
        { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: `answer ${requests.length}` } },
        { type: 'content_block_stop', index: 0 },
        { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage },
        { type: 'message_stop' },
      ];
      return new Response(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
    },
  });
}

writeFileSync(join(dir, 'recipe.json'), JSON.stringify({
  name: 'Outage', agent: { name: 'agent', model: 'claude-opus-5-5', systemPrompt: 'Answer briefly.' },
  modules: { subagents: false, lessons: false, retrieval: false, wake: false, workspace: false },
}));
let host: ChildProcess;
let socket: Socket;
let completed = 0;
const alerts: string[] = [];
const posts: number[] = [];   // what reaches the operator's webhook
Bun.serve({ hostname: '127.0.0.1', port: PORT + 1, fetch() { posts.push(Date.now()); return new Response('ok'); } });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(what: string, check: () => boolean, ms: number) {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error(`waited ${ms / 1000} s for: ${what}\n${log().slice(-4000)}`);
    await sleep(200);
  }
}
const log = () => (existsSync(join(data, 'headless.log')) ? readFileSync(join(data, 'headless.log'), 'utf8') : '');
async function start() {
  host = spawn(process.execPath, [resolve('src/index.ts'), join(dir, 'recipe.json'), '--headless'], {
    cwd: dir, stdio: ['ignore', 'inherit', 'inherit'],
    env: { PATH: process.env.PATH, HOME: dir, XDG_CONFIG_HOME: dir, DATA_DIR: data, CONNECTOME_UPDATE_CHECK: '0',
      CONNECTOME_OPS_WEBHOOK: `http://127.0.0.1:${PORT + 1}/`,
      ANTHROPIC_API_KEY: 'sk-ant-stand-in', ANTHROPIC_BASE_URL: `http://${NAME}:${PORT}` },
  });
  let ready = false;
  for (let i = 0; i < 300 && !ready; i++) {
    await sleep(200);
    ready = await new Promise((done) => {
      const s = createConnection(join(data, 'ipc.sock'));
      s.once('error', () => done(false));
      s.once('connect', () => { socket = s; done(true); });
    });
  }
  if (!ready) throw new Error(`the host took no connection\n${log().slice(-4000)}`);
  let rest = '';
  socket.on('error', () => {});
  socket.on('data', (chunk) => {
    rest += chunk;
    const lines = rest.split('\n');
    rest = lines.pop()!;
    for (const line of lines) {
      const event = JSON.parse(line);
      if (event.type === 'inference:completed') completed++;
      if (event.type === 'ops:alert') alerts.push(`${event.kind}: ${event.message}`);
    }
  });
  socket.write(`${JSON.stringify({ type: 'subscribe', events: ['inference:completed', 'ops:alert'] })}\n`);
  await sleep(2_000);
}
const say = (content: string) => socket.write(`${JSON.stringify({ type: 'text', content })}\n`);
const times = (text: string, word: string) => text.split(word).length - 1;
const messagesOf = (body: string) => JSON.stringify(JSON.parse(body).messages);
const minutes = Number(process.env.OUTAGE_MINUTES ?? 12.5);
let bad = 0;
function check(what: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) bad++;
  console.log(`CHECK ${ok ? 'ok' : 'NOT OK'}: ${what}: ${JSON.stringify(got)}${ok ? '' : `, expected ${JSON.stringify(want)}`}`);
}
function kinds(title: string, text: string) {
  const counts = new Map<string, number>();
  for (const line of text.split('\n').filter(Boolean)) {
    const kind = line.replace(/20\d\d-\d\d-\d\dT[\d:.]+Z/g, 'TIME').replace(/\d+/g, 'N').slice(0, 230);
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  console.log(`LINES ${title}: ${text.split('\n').filter(Boolean).length}`);
  for (const [kind, n] of counts) console.log(`  ${n} x ${kind}`);
}

try {
  resolvable(true);
  provider(true);
  await start();
  say('ALPHA');
  await until('an answer while all is well', () => completed === 1, 60_000);
  await sleep(3_000);

  if (process.env.PART === '2') {
    console.log('\n== a message in the middle of a ten-minute gap');
    let mark = log().length;
    provider(false);
    say('FOXTROT');
    await sleep(24 * 60_000);   // re-sends after 2, 4, ... 20 minutes; the next is due after 30
    kinds('24 minutes without the provider', log().slice(mark));
    console.log(`posts to the webhook: ${posts.length}`);
    const before = requests.length;
    mark = log().length;
    provider(true);
    await sleep(60_000);
    check('requests in the first minute after it is back', requests.length - before, 0);
    const said = Date.now();
    say('GOLF');
    await until('an answer to the message in the gap', () => completed === 2, 60_000);
    console.log(`answered ${((Date.now() - said) / 1000).toFixed(1)} s after the message`);
    check('answered within ten seconds', Date.now() - said < 10_000, true);
    await sleep(11 * 60_000);   // past the time the next re-send was due
    check('requests after the message', requests.length - before, 1);
    check('each message in that request', ['FOXTROT', 'GOLF'].map((w) => times(requests.at(-1)!.body, w)), [1, 1]);
    kinds('after it was back', log().slice(mark));
  } else {
    console.log(`\n== the name isn't found, ${minutes} minutes`);
    let mark = log().length;
    provider(false);
    resolvable(false);
    await sleep(35_000);
    say('BRAVO');
    await sleep(180_000);
    say('CHARLIE');
    await sleep(minutes * 60_000 - 215_000);
    kinds('during the outage', log().slice(mark));
    console.log(`posts to the webhook: ${posts.length}; alerts traced: ${alerts.length}`);
    let before = requests.length;
    let back = Date.now();
    mark = log().length;
    provider(true);
    resolvable(true);
    await until('an answer after the first outage', () => completed === 2, 300_000);
    console.log(`answered ${Math.round((Date.now() - back) / 1000)} s after the connection was back`);
    check('answered within 130 seconds', Date.now() - back < 130_000, true);
    await sleep(150_000);
    kinds('after the first outage', log().slice(mark));
    check('requests once it was back', requests.length - before, 1);
    check('each message in that request', ['ALPHA', 'BRAVO', 'CHARLIE'].map((w) => times(requests.at(-1)!.body, w)), [1, 1, 1]);

    console.log('\n== the connection is refused, with a restart in the middle');
    mark = log().length;
    provider(false);
    say('DELTA');
    await sleep(150_000);
    const ended = new Promise((r) => host.once('exit', r));
    host!.kill('SIGTERM');
    await ended;
    await start();
    await sleep(20_000);
    before = requests.length;
    provider(true);
    await sleep(180_000);
    const alone = requests.length - before;
    console.log(`by itself after the restart: ${alone} request(s)`);
    say('ECHO');
    await until('an answer after the restart', () => completed === 3 + alone, 300_000);
    await sleep(5_000);
    kinds('second outage, restart and after', log().slice(mark));
    check('requests after the restart', requests.length - before, alone + 1);
    check('each message in the last request', ['DELTA', 'ECHO'].map((w) => times(requests.at(-1)!.body, w)), [1, 1]);
  }
  const rows = messagesOf(requests.at(-1)!.body);
  check('words about failures in what the model is sent', ['inference-failed', 'Connection error'].map((w) => times(rows, w)), [0, 0]);
} catch (error) {
  bad++;
  console.log(`NOT OK: ${error instanceof Error ? error.message : String(error)}`);
} finally {
  const calls = spawnSync('bash', ['-c', `ls -l ${data}/*.jsonl ${data}/logs 2>/dev/null; find ${dir} -name '*llm*' -size +0`], { encoding: 'utf8' }).stdout;
  console.log(`requests: ${requests.length} streamed, ${others} others`);
  console.log(`\ncall logs:\n${calls}`);
  host!?.kill('SIGTERM');
  provider(false);
}
process.exit(bad ? 1 : 0);
