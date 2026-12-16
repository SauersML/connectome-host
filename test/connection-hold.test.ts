import { describe, expect, spyOn, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentFramework, type ProcessEvent } from '@animalabs/agent-framework';
import { MembraneError, type Membrane } from '@animalabs/membrane';
import { connectionHold } from '../src/connection-hold.js';

const failure = (code?: string, extra: object = {}) => new MembraneError({
  type: 'network', retryable: true, message: 'fetch failed', rawError: { cause: { code } }, ...extra,
} as never);

/** A hook on a clock of its own, `minutes` for its next failure, and what it told. */
function hook() {
  let now = Date.parse('2026-01-05T00:00:00Z');
  const told: string[] = [];
  const { hold, reached } = connectionHold((_agent, message) => { told.push(message); }, { now: () => now });
  return { told, reached: () => reached('agent'), after: (minutes: number, error: Error = failure('ENOTFOUND')) => { now += minutes * 60_000; return hold(error, 'agent'); } };
}

describe('connectionHold', () => {
  test("leaves the first two failures to the turn's own retries, then holds without end, longer as the outage gets longer", () => {
    const h = hook();
    expect([h.after(0), h.after(0)]).toEqual([undefined, undefined]);
    expect(h.after(0)).toEqual({ holdMs: 120_000, reason: 'no connection to the model provider since 2026-01-05T00:00:00.000Z' });
    const gaps: number[] = [];
    for (let passed = 0, gap = 2; passed + gap <= 7 * 24 * 60; passed += gap, gap = gaps.at(-1)!) gaps.push(h.after(gap)!.holdMs / 60_000);
    expect(gaps.slice(0, 12).map((gap) => Number(gap.toFixed(2)))).toEqual([2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2.2, 2.42]);
    expect(gaps.at(-1)).toBe(10);
    expect(gaps).toHaveLength(1024);
  });

  test('lets the next try go when the framework asks again with the same error', () => {
    const h = hook();
    h.after(0); h.after(0);
    const error = failure('ENOTFOUND');
    expect(h.after(0, error)).toBeDefined();
    expect(h.after(2, error)).toBeUndefined();
  });

  test('tells once, after ten minutes', () => {
    const h = hook();
    h.after(0); h.after(0);
    for (let i = 0; i < 4; i++) h.after(2);
    expect(h.told).toEqual([]);
    for (let i = 0; i < 10; i++) h.after(2);
    expect(h.told).toEqual(['no connection to the model provider since 2026-01-05T00:00:00.000Z; '
      + 'trying again by itself, at most 10 minutes apart']);
  });

  test('holds nothing for a call that reached a server, and a later outage starts afresh', () => {
    for (const other of [failure('ECONNRESET'), failure(undefined, { httpStatus: 502 }), new MembraneError({ type: 'server', retryable: true, message: 'down' } as never)]) {
      const h = hook();
      h.after(0); h.after(0);
      expect(h.after(0, other)).toBeUndefined();
      expect(h.after(0)).toBeUndefined();
    }
    const h = hook();
    h.after(0); h.after(0); h.after(0);
    expect(h.after(8)).toBeUndefined();
  });

  test('a call that got through ends the outage, and the log says after how many failed calls', () => {
    const h = hook();
    const logged = spyOn(console, 'error').mockImplementation(() => {});
    try {
      h.after(0); h.after(0); h.reached();
      expect(logged).not.toHaveBeenCalled();
      h.after(0); h.after(0); h.after(0); h.after(2); h.reached(); h.reached();
      expect(logged.mock.calls).toEqual([['[provider-cooldown] agent=agent no connection to the model provider since 2026-01-05T00:00:00.000Z is over, after 4 failed calls']]);
      expect(h.after(0)).toBeUndefined();
    } finally {
      logged.mockRestore();
    }
  });

  const times = (sent: string) => ['are you there?', 'still there?'].map((words) => sent.split(words).length - 1);

  /** A host over `store` whose provider can be reached from call `from` on. */
  async function started(store: string, from: number, onCall: (calls: number, say: (id: string, text: string) => void) => void = () => {}) {
    let calls = 0;
    let sent = '';
    const membrane = {
      streamYielding(request: { messages: unknown }) {
        sent = JSON.stringify(request.messages);
        onCall(++calls, say);
        const events = calls < from ? [{ type: 'error', error: failure('ENOTFOUND') }] : [{ type: 'complete', response: {
          content: [{ type: 'text', text: 'here' }], stopReason: 'end_turn', rawAssistantText: 'here', toolCalls: [], toolResults: [],
          usage: { inputTokens: 1, outputTokens: 1 },
          details: { stop: { reason: 'end_turn', wasTruncated: false }, model: { requested: 'm', actual: 'm', provider: 'mock' } },
        } }];
        return { isWaitingForTools: false, pendingToolCallIds: [], toolDepth: 0, cancel() {}, provideToolResults() {},
          async *[Symbol.asyncIterator]() { yield* events; } };
      },
    } as unknown as Membrane;
    const framework = await AgentFramework.create({
      storePath: store, membrane, modules: [], agents: [{ name: 'agent', model: 'm', systemPrompt: 'You are agent.' }],
      providerHold: connectionHold(() => {}, { shortestMs: 1_000 }).hold,
    });
    const say = (messageId: string, text: string) => framework.pushEvent({
      type: 'mcpl:channel-incoming', serverId: 'chat', channelId: 'chat:dm', messageId, author: { id: 'u-1', name: 'someone' },
      content: [{ type: 'text', text }], timestamp: new Date().toISOString(), tags: ['chat:addressed'], triggerInference: true,
    } as unknown as ProcessEvent);
    const answered = new Promise<void>((resolve) => framework.onTrace((event) => {
      if (event.type === 'inference:completed' && sent.includes('still there?')) resolve();
    }));
    framework.start();
    return { framework, say, answered, calls: () => calls, sent: () => sent };
  }
  const newStore = () => join(mkdtempSync(join(tmpdir(), 'connection-hold-')), 'store');

  test('messages sent while nothing can be reached are answered together, once something can, with nothing in the agent\'s history about it', async () => {
    const host = await started(newStore(), 7, (calls, say) => { if (calls === 4) setTimeout(() => say('m-2', 'still there?'), 300); });
    host.say('m-1', 'are you there?');
    await host.answered;
    const { messages } = host.framework.getAgent('agent')!.getContextManager().queryMessages({});
    await host.framework.stop();
    expect(host.calls()).toBe(7);
    expect(times(host.sent())).toEqual([1, 1]);
    expect(messages.map((m) => m.content.map((b) => (b as { text?: string }).text).join('')))
      .toEqual([expect.stringContaining('are you there?'), expect.stringContaining('still there?'), 'here']);
  }, 30_000);

  test('a restart during the wait sends nothing twice', async () => {
    const store = newStore();
    const away = await started(store, Infinity);
    away.say('m-1', 'are you there?');
    while (away.calls() < 4) await new Promise((resolve) => setTimeout(resolve, 20));
    await away.framework.stop();
    const back = await started(store, 1);
    back.say('m-2', 'still there?');
    await back.answered;
    await back.framework.stop();
    expect(times(back.sent())).toEqual([1, 1]);
  }, 30_000);
});
