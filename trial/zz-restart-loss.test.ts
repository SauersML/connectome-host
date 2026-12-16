// What an ordinary stop and start loses for a person who writes in a channel.
// A real MCPL child sends the messages; only the model is a stand-in.
import { it } from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { appendFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { StreamEvent } from '@animalabs/membrane';
import { AgentFramework } from '../src/index.js';
import { MockMembrane, MockYieldingStream, createMockResponse } from './helpers/mock-membrane.js';
import { jsonLines } from './helpers/json-lines.js';

// The usual fixture, which also writes down the host's answer to each message.
const FIXTURES = join(import.meta.dirname, 'fixtures');
const FIXTURE = join(FIXTURES, 'zz-answers.mjs');
const LAST = '  // Responses to our own requests (register, incoming, push) need no handling.';
const source = readFileSync(join(FIXTURES, 'wake-locus-mcpl-server.mjs'), 'utf8');
assert.ok(source.includes(LAST));
writeFileSync(FIXTURE, source.replace(LAST, "  if (msg.id >= 500) log('answered', { id: msg.id, result: msg.result, error: msg.error });"));

const ROOM = 'discord:g1:room';
type Status = { event: string; result?: { results?: Array<{ messageId: string; accepted: boolean }> }; error?: unknown };
type Internals = {
  channelRegistry: { listChannelsRaw(): unknown[] };
  pendingRequests: unknown[];
  queue: { depth: number };
  agents: Map<string, { getContextManager(): { queryMessages(q: object): { messages: Array<{ participant: string; content: Array<{ text?: string }> }> } } }>;
};
const inside = (f: AgentFramework): Internals => f as unknown as Internals;
const rows = (f: AgentFramework): string[] => inside(f).agents.get('assistant')!.getContextManager()
  .queryMessages({}).messages.map((m) => `${m.participant}: ${m.content.map((b) => b.text ?? '').join(' ')}`);
const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
async function waitFor(cond: () => boolean, what: string): Promise<void> {
  for (const end = Date.now() + 15_000; Date.now() < end; await pause(25)) if (cond()) return;
  throw new Error(`timed out waiting for: ${what}`);
}

/** Says the first words of an answer, then goes on until it is cancelled. */
class HalfAnswer extends MockYieldingStream {
  private stop!: () => void;
  private readonly stopped = new Promise<void>((r) => { this.stop = r; });
  constructor() { super([]); }
  override cancel(): void { this.stop(); }
  override async *[Symbol.asyncIterator](): AsyncGenerator<StreamEvent> {
    yield { type: 'block', event: { event: 'block_start', index: 0, block: { type: 'text' } } } as StreamEvent;
    yield { type: 'tokens', content: 'Yes, and the', meta: { type: 'text', visible: true, blockIndex: 0 } } as StreamEvent;
    await this.stopped;
    yield { type: 'aborted', reason: 'user' } as StreamEvent;
  }
}
class HalfMembrane extends MockMembrane {
  override streamYielding(request: Parameters<MockMembrane['streamYielding']>[0]): MockYieldingStream {
    this.calls.push(request);
    return new HalfAnswer();
  }
}

function home() {
  const dir = mkdtempSync(join(tmpdir(), 'restart-loss-'));
  const status = join(dir, 'status.jsonl');
  const commands = join(dir, 'commands.txt');
  let n = 0;
  return {
    status: () => jsonLines<Status>(status),
    say: (text: string) => appendFileSync(commands, `incoming ${ROOM} m-${++n} addressed ${text}\n`),
    async start(membrane: MockMembrane, modules: unknown[] = []): Promise<AgentFramework> {
      writeFileSync(commands, '');
      const framework = await AgentFramework.create({
        storePath: join(dir, 'store.chronicle'),
        membrane: membrane.asMembrane(),
        agents: [{ name: 'assistant', model: 'test-model', systemPrompt: 'You are a test agent.' }],
        mcplServers: [{ id: 'chat', command: process.execPath, args: [FIXTURE], env: { STATUS_PATH: status, COMMAND_PATH: commands } }],
        modules: modules as never,
      });
      await framework.start();
      await waitFor(() => inside(framework).channelRegistry.listChannelsRaw().length >= 2, 'channel registration');
      return framework;
    },
  };
}
const answering = (text: string): MockMembrane => {
  const m = new MockMembrane();
  m.pushResponse(createMockResponse([{ type: 'text', text }]));
  return m;
};

it('control: without a stop, the message is answered', async () => {
  const h = home();
  const membrane = answering('Yes, and the door is open.');
  const f = await h.start(membrane);
  h.say('are_you_there');
  await waitFor(() => h.status().some((s) => s.event === 'publish'), 'the answer in the channel');
  await f.stop();
  assert.equal(membrane.calls.length, 1);
});

it('a message whose answer the stop cut off gets its answer after the start', async () => {
  const h = home();
  const half = new HalfMembrane();
  const first = await h.start(half);
  h.say('are_you_there');
  await waitFor(() => half.calls.length === 1, 'the turn');
  await pause(300);
  await first.stop();

  const after = answering('Yes, and the door is open.');
  const second = await h.start(after);
  await pause(5_000);
  const woken = after.calls.length;
  console.log(`after the start: provider calls ${woken}, wakes queued ${inside(second).pendingRequests.length}`);
  console.log(`stored: ${JSON.stringify(rows(second))}`);
  h.say('hello_again');
  await waitFor(() => after.calls.length > woken, 'the next message\'s turn');
  console.log(`what the next turn is shown: ${JSON.stringify(after.calls.at(-1)!.messages)}`);
  await second.stop();
  assert.ok(half.calls.length === 1 && woken >= 1, 'the start asks for the cut-off answer');
});

it('a message the host answered as accepted is stored, though the stop came first', async () => {
  const h = home();
  const busy = {
    name: 'busy', entered: false,
    async start() {}, async stop() {}, getTools: () => [],
    async handleToolCall() { return { success: true }; },
    async onProcess(event: { type: string }) {
      if (event.type === 'mcpl:channel-incoming' && !this.entered) { this.entered = true; await pause(2_000); }
      return {};
    },
  };
  const first = await h.start(answering('one'), [busy]);
  h.say('first_message');
  await waitFor(() => busy.entered, 'the busy step');
  h.say('second_message');
  await waitFor(() => h.status().some((s) => s.result?.results?.some((r) => r.messageId === 'm-2')), 'the host\'s answer to the second');
  console.log(`the host's answers: ${JSON.stringify(h.status().filter((s) => s.event === 'answered'))}; still queued: ${inside(first).queue.depth}`);
  await first.stop();

  const second = await h.start(answering('two'));
  await pause(1_000);
  console.log(`stored: ${JSON.stringify(rows(second))}`);
  const kept = rows(second).some((r) => r.includes('second_message'));
  await second.stop();
  assert.ok(kept, 'the accepted message is in the store');
});
