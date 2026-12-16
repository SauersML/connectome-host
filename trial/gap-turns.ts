// How many turns 60 messages make that reach the framework at once, each of them one that wakes the agent.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentFramework, type ProcessEvent } from '@animalabs/agent-framework';
import type { Membrane } from '@animalabs/membrane';

for (const [how, spread] of [['at once', 0], ['one every 200 ms', 200]] as const) {
  const seen: number[] = [];
  const membrane = {
    streamYielding(request: { messages: unknown }) {
      seen.push(JSON.stringify(request.messages).split('said number').length - 1);
      return { isWaitingForTools: false, pendingToolCallIds: [], toolDepth: 0, cancel() {}, provideToolResults() {},
        async *[Symbol.asyncIterator]() {
          await new Promise((r) => setTimeout(r, 1_500));
          yield { type: 'complete', response: {
            content: [{ type: 'text', text: 'read' }], stopReason: 'end_turn', rawAssistantText: 'read', toolCalls: [], toolResults: [],
            usage: { inputTokens: 1, outputTokens: 1 },
            details: { stop: { reason: 'end_turn', wasTruncated: false }, model: { requested: 'm', actual: 'm', provider: 'mock' } },
          } };
        } };
    },
  } as unknown as Membrane;
  const framework = await AgentFramework.create({
    storePath: join(mkdtempSync(join(tmpdir(), 'gap-turns-')), 'store'), membrane, modules: [],
    agents: [{ name: 'agent', model: 'm', systemPrompt: 'You are agent.' }],
  });
  framework.start();
  for (let i = 1; i <= 60; i++) {
    framework.pushEvent({
      type: 'mcpl:channel-incoming', serverId: 'chat', channelId: `chat:${i % 3}`, messageId: `m-${i}`, author: { id: `u-${i % 5}`, name: `person ${i % 5}` },
      content: [{ type: 'text', text: `said number ${i}` }], timestamp: new Date().toISOString(), tags: ['chat:addressed'], triggerInference: true,
    } as unknown as ProcessEvent);
    if (spread) await new Promise((r) => setTimeout(r, spread));
  }
  await new Promise((r) => setTimeout(r, 12_000));
  await framework.stop();
  console.log(`TURNS ${how}: ${seen.length}, messages in each request: ${seen.join(', ')}`);
}
process.exit(0);
