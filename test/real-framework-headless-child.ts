import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AgentFramework } from '@animalabs/agent-framework';
import { Membrane, MockAdapter, NativeFormatter, serverError } from '@animalabs/membrane';
import { runHeadless } from '../src/headless.ts';
import type { AppContext } from '../src/index.ts';

const dataDir = process.env.DATA_DIR!;
// FIXTURE_FIRST_CALL_FAILS=1: a text starts a turn, and the first turn's one call fails, so it waits a minute to be sent again.
const firstCallFails = process.env.FIXTURE_FIRST_CALL_FAILS === '1';
let calls = 0;
class Provider extends MockAdapter {
  override async stream(...args: Parameters<MockAdapter['stream']>) {
    if (firstCallFails && ++calls === 1) throw serverError('the provider is down', 502);
    return super.stream(...args);
  }
}
const texts = {
  name: 'texts',
  async start() {},
  async stop() {},
  getTools: () => [],
  async handleToolCall() { return { success: false, error: 'no tools' }; },
  async onProcess(event: { type: string; content?: unknown }) {
    if (event.type !== 'external-message') return {};
    return { addMessages: [{ participant: 'user', content: [{ type: 'text', text: String(event.content) }] }], requestInference: true };
  },
};
const heldProcessing = {
  name: 'held-processing',
  async start() {},
  async stop() {},
  getTools: () => [],
  async handleToolCall() { return { success: false, error: 'no tools' }; },
  async onProcess(event: { type: string }) {
    if (event.type !== 'external-message') return {};
    await Bun.sleep(900);
    writeFileSync(join(dataDir, 'processed-at'), String(Date.now()));
    return {};
  },
};
const framework = await AgentFramework.create({
  storePath: join(dataDir, 'store'),
  membrane: new Membrane(new Provider({ defaultResponse: 'heard' }), { formatter: new NativeFormatter() }),
  agents: [{ name: 'resident', model: 'mock', systemPrompt: 'test', maxTokens: 64 }],
  modules: [(firstCallFails ? texts : heldProcessing) as never],
  ...(firstCallFails ? { errorPolicy: { maxRetries: 0, onInferenceError: () => ({ retry: false }) }, exhaustedTurnRearmMs: [60_000] } : {}),
});
framework.start();
await runHeadless({
  recipe: { name: 'Real framework test', agent: { name: 'resident' } },
  agentName: 'resident',
  framework,
} as unknown as AppContext);
