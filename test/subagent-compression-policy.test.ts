import { describe, test, expect } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AgentFramework, KnowledgeStrategy } from '@animalabs/agent-framework';
import type { Module, ToolCall } from '@animalabs/agent-framework';
import { Membrane, NativeFormatter } from '@animalabs/membrane';
import type { ProviderAdapter, ProviderRequest, ProviderResponse, StreamCallbacks } from '@animalabs/membrane';
import { subagentModuleConfig } from '../src/framework-agent-config.js';
import { SubagentModule } from '../src/modules/subagent-module.js';
import { validateRecipe } from '../src/recipe.js';
import { recipeAgentConfigs } from './recipe-agent-configs.js';

const MODEL = 'claude-opus-5-5';
const RECOVERY = {
  compressionRefusalCurveFallbacks: 0,
  compressionSourceOnlyFallback: true,
  compressionMergeSourceOnlyFallback: true,
  compressionToolProseFallback: { intoTool: 'journal', fromTools: ['think'] },
  compressionFallbackModel: 'claude-sonnet-5-5',
  compressionSplitFallback: true,
  compressionSplitPlaceholder: true,
  compressionSplitMaxCallsPerChunk: 3,
  compressionSplitMaxCallsPer10Min: 12,
};
const defaults = (new KnowledgeStrategy({ compressionModel: MODEL }) as unknown as { config: Record<string, unknown> }).config;

describe("a subagent's strategy, for a spawn and a fork", () => {
  test("takes the resident's recovery settings, and neither its model nor its request budget", async () => {
    const { spawn, fork } = await recipeAgentConfigs({
      strategy: { ...RECOVERY, compressionModel: 'claude-haiku-5-5', compressionContextBudgetTokens: 600_000 },
    });
    for (const { strategy } of [spawn, fork]) {
      expect(strategy.config).toMatchObject({
        ...RECOVERY, compressionModel: MODEL, compressionContextBudgetTokens: defaults.compressionContextBudgetTokens,
      });
    }
  });

  test('has no fallback to the model it compresses with', async () => {
    const { spawn, fork } = await recipeAgentConfigs({ strategy: RECOVERY }, { model: RECOVERY.compressionFallbackModel });
    for (const { strategy } of [spawn, fork]) {
      expect(strategy.config.compressionFallbackModel).toBeUndefined();
      expect(strategy.config.compressionSplitFallback).toBe(true);
    }
  });

  test("keeps context-manager's defaults where the recipe sets none", async () => {
    const { spawn, fork } = await recipeAgentConfigs({});
    for (const { strategy } of [spawn, fork]) {
      for (const key of Object.keys(RECOVERY)) expect(strategy.config[key]).toEqual(defaults[key]);
    }
  });
});

/** Refuses every summary asked of `refuses`; the subagent reads `pages` pages, then answers. */
class Model {
  readonly name = 'stand-in';
  readonly summariesAskedOf: string[] = [];
  private reads = 0;
  constructor(private readonly refuses: string, private readonly pages: number) {}
  supportsModel() { return true; }
  async complete(request: ProviderRequest) {
    this.summariesAskedOf.push(request.model);
    return request.model === this.refuses ? this.reply(request, [], 'refusal') : this.reply(request, [{ type: 'text', text: 'We read some pages.' }], 'end_turn');
  }
  async stream(request: ProviderRequest, callbacks: StreamCallbacks) {
    if (this.reads++ < this.pages) {
      // The last page takes the stream past its token limit, so the framework compiles the history afresh.
      return this.reply(request, [{ type: 'tool_use', id: `read-${this.reads}`, name: 'book--read', input: {} }], 'tool_use', this.reads === this.pages ? 500_001 : 1);
    }
    callbacks.onChunk('read it all');
    return this.reply(request, [{ type: 'text', text: 'read it all' }], 'end_turn');
  }
  private reply(request: ProviderRequest, content: unknown[], stopReason: string, inputTokens = 1) {
    return { content, stopReason, usage: { inputTokens, outputTokens: 1 }, model: request.model, rawRequest: request, raw: {} } as unknown as ProviderResponse;
  }
}

test('a subagent whose own model refuses every summary goes on with those its fallback model writes', async () => {
  const model = 'claude-sonnet-4-5';
  const fallback = 'claude-haiku-4-5';
  const pages = 18;
  const recipe = validateRecipe({
    name: 'r', agent: { systemPrompt: 'sys', strategy: { type: 'autobiographical', compressionFallbackModel: fallback } }, modules: { subagents: true },
  });
  const adapter = new Model(model, pages);
  const subagent = new SubagentModule(subagentModuleConfig(recipe, 'parent', model, 'UTC'));
  let read = 0;
  const book = {
    name: 'book', start: async () => {}, stop: async () => {}, onProcess: async () => ({}),
    getTools: () => [{ name: 'read', description: 'Read the next page.', inputSchema: { type: 'object', properties: {} } }],
    handleToolCall: async (call: ToolCall) => {
      if (++read === pages) {
        const context = framework.getAgent(call.callerAgentName!)!.getContextManager();
        for (let i = 0; i < pages && !context.isReady(); i++) await context.tick();
      }
      return { success: true, data: `page ${read}: ${'lorem ipsum dolor sit amet '.repeat(795)}` };
    },
  };
  const dir = mkdtempSync(join(tmpdir(), 'subagent-refused-summary-'));
  const framework = await AgentFramework.create({
    storePath: join(dir, 'store'),
    membrane: new Membrane(adapter as unknown as ProviderAdapter, { formatter: new NativeFormatter() }),
    agents: [{ name: 'parent', model, systemPrompt: 'sys' }],
    modules: [book as unknown as Module, subagent as unknown as Module],
  });
  subagent.setFramework(framework);
  framework.start();
  try {
    const result = await subagent.handleToolCall({
      id: 'c-1', name: 'spawn', callerAgentName: 'parent',
      input: { name: 'reader', systemPrompt: 'Read the book.', task: 'Read every page.', sync: true },
    });
    expect(result.error).toBeUndefined();
    expect(JSON.stringify(result.data)).toContain('read it all');
    expect(new Set(adapter.summariesAskedOf)).toEqual(new Set([model, fallback]));
  } finally {
    try { await framework.stop(); } finally { rmSync(dir, { recursive: true, force: true }); }
  }
}, 30_000);
