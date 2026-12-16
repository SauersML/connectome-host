import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentFramework, type Module, type ProcessEvent } from '@animalabs/agent-framework';
import { Membrane } from '@animalabs/membrane';
import { buildFrameworkAgentConfig } from '../src/framework-agent-config.js';
import { LoggingAnthropicAdapter } from '../src/logging-adapter.js';
import { recipeFormatter } from '../src/recipe-formatter.js';
import { validateRecipe } from '../src/recipe.js';

const MODEL = 'claude-opus-4-6';
const MARKER = 'Human: user: ';

const recipeWith = (agent: Record<string, unknown>) =>
  validateRecipe({ name: 'stop-sequences', agent: { systemPrompt: 'sys', ...agent } });

const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

type Reply = Array<{ text: string } | { call: string }>;
type Body = { messages: unknown[]; stop_sequences?: string[] };

/** The API's stream for `reply`, which ends where a text writes one of the request's stop sequences. */
function* streamed(body: Body, reply: Reply) {
  yield { type: 'message_start', message: { model: MODEL, usage: { input_tokens: 1 } } };
  let stop: string | undefined;
  let last = '';
  for (const [index, block] of reply.entries()) {
    if (stop !== undefined) break;
    if ('call' in block) {
      last = 'call';
      yield { type: 'content_block_start', index, content_block: { type: 'tool_use', id: `toolu_${body.messages.length}_${index}`, name: block.call, input: {} } };
      yield { type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: '{}' } };
    } else {
      last = 'text';
      stop = body.stop_sequences?.find((s) => block.text.includes(s));
      const text = stop === undefined ? block.text : block.text.slice(0, block.text.indexOf(stop));
      yield { type: 'content_block_start', index, content_block: { type: 'text', text: '' } };
      if (text !== '') yield { type: 'content_block_delta', index, delta: { type: 'text_delta', text } };
    }
    yield { type: 'content_block_stop', index };
  }
  const stop_reason = stop !== undefined ? 'stop_sequence' : last === 'call' ? 'tool_use' : 'end_turn';
  yield { type: 'message_delta', delta: { stop_reason, stop_sequence: stop ?? null }, usage: { output_tokens: 1 } };
  yield { type: 'message_stop' };
}

/** The host's adapter and agent config in a real framework, with a model that gives `replies` in order. */
async function run(agent: Record<string, unknown>, replies: Reply[]) {
  const recipe = recipeWith(agent);
  const bodies: Body[] = [];
  const troubles: string[] = [];
  let notes = 0;
  const adapter = new LoggingAnthropicAdapter({ apiKey: 'test', cacheKeepalive: { enabled: false } }, '/dev/null');
  (adapter as unknown as { client: unknown }).client = {
    withOptions() { return this; },
    messages: {
      stream: async (body: Body) => {
        const reply = replies[bodies.length] ?? [{ text: 'No reply was scripted.' }];
        bodies.push(structuredClone(body));
        return { controller: { abort() {} }, async *[Symbol.asyncIterator]() { yield* streamed(body, reply); } };
      },
    },
  };
  const inbox: Module = {
    name: 'inbox',
    async start() {},
    async stop() {},
    getTools: () => [{ name: 'note', description: 'Takes a note.', inputSchema: { type: 'object', properties: {} } }],
    async handleToolCall() { notes++; return { success: true, data: 'noted' }; },
    async onProcess(event: ProcessEvent) {
      if (event.type !== 'external-message') return {};
      const text = String((event as { content?: unknown }).content);
      return { addMessages: [{ participant: 'user', content: [{ type: 'text' as const, text }] }], requestInference: true };
    },
  };
  const dir = mkdtempSync(join(tmpdir(), 'stop-sequences-'));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  const framework = await AgentFramework.create({
    storePath: join(dir, 'store'),
    membrane: new Membrane(adapter, { formatter: recipeFormatter(recipe, 'anthropic', MODEL), assistantParticipant: 'prime' }),
    agents: [buildFrameworkAgentConfig(recipe, 'prime', MODEL, undefined)],
    modules: [inbox],
  });
  cleanups.push(() => framework.stop());
  framework.onTrace((event) => {
    if (/^inference:(failed|exhausted|aborted|stream_restarted)$/.test(event.type)) troubles.push(event.type);
  });
  await framework.start();
  return {
    bodies,
    troubles,
    notes: () => notes,
    say: async (content: string) => {
      framework.pushEvent({ type: 'external-message', source: 'test', content, metadata: {} } as unknown as ProcessEvent);
      await framework.runUntilIdle();
    },
    stored: () => JSON.stringify(framework.getAgent('prime')!.getContextManager().getAllMessages().map((m) => [m.participant, m.content])),
  };
}

describe('agent.stopSequences', () => {
  test('goes out with the agent\'s requests when set, and nothing goes out in its place otherwise', async () => {
    const set = await run({ stopSequences: [MARKER] }, [[{ text: 'Hello.' }]]);
    await set.say('Hi.');
    expect(set.bodies.map((body) => body.stop_sequences)).toEqual([[MARKER]]);

    const unset = await run({}, [[{ text: 'Hello.' }]]);
    await unset.say('Hi.');
    expect(unset.bodies).toHaveLength(1);
    expect(unset.bodies[0]).not.toHaveProperty('stop_sequences');
  });

  test('a reply that opens with an entry ends the turn with no retry, after the call before it ran, and the next message is answered', async () => {
    const agent = await run({ stopSequences: [MARKER] }, [
      [{ text: `${MARKER}Ada: Good morning.` }],
      [{ call: 'inbox--note' }],
      [{ text: `${MARKER}Ada: I agree.` }],
      [{ text: 'Hello again.' }],
    ]);
    await agent.say('Hi.');
    expect(agent.bodies).toHaveLength(1);

    await agent.say('Take a note.');
    expect(agent.notes()).toBe(1);
    expect(agent.bodies).toHaveLength(3);
    expect(agent.stored()).not.toContain('Ada');

    await agent.say('Still there?');
    expect(agent.bodies).toHaveLength(4);
    expect(JSON.stringify(agent.bodies[3]!.messages)).toContain('noted');
    expect(agent.stored()).toContain('Hello again.');
    expect(agent.troubles).toEqual([]);
  });

  test('loads with bedrock, and stops the load where it would do nothing or harm', () => {
    expect(recipeWith({ provider: 'bedrock', stopSequences: [MARKER] }).agent.stopSequences).toEqual([MARKER]);
    for (const [agent, message] of [
      [{ stopSequences: [] }, /agent\.stopSequences must be a non-empty list of strings/],
      [{ stopSequences: MARKER }, /agent\.stopSequences must be a non-empty list of strings/],
      [{ stopSequences: ['\n'] }, /agent\.stopSequences.* must be a string that is not blank/],
      [{ stopSequences: [MARKER], provider: 'openai-responses' }, /agent\.stopSequences only applies to agent\.provider "anthropic" or "bedrock"/],
      [{ stopSequences: [MARKER], formatter: 'anthropic-xml' }, /agent\.stopSequences can't be used with agent\.formatter "anthropic-xml"/],
    ] as const) {
      expect(() => recipeWith(agent)).toThrow(message);
    }
  });
});
