/**
 * `modules.heartbeat` (agent-framework's heartbeat, `FrameworkConfig.heartbeat`):
 * recipe validation, the refusal beside heartbeat-mcpl, and the options the
 * host hands agent-framework.
 */
import { describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { validateRecipe } from '../src/recipe.js';
import { heartbeatOptionsFor, isHeartbeatMcpl, tickInput, withoutHeartbeatMcpl } from '../src/heartbeat-options.js';

function recipe(heartbeat: unknown, extra: Record<string, unknown> = {}) {
  return { name: 'heartbeat-test', agent: { systemPrompt: 'sys' }, modules: { heartbeat }, ...extra };
}

describe('recipe: modules.heartbeat', () => {
  test('takes true, false, and every key agent-framework reads, as written', () => {
    expect(validateRecipe(recipe(true)).modules!.heartbeat).toBe(true);
    expect(validateRecipe(recipe(false)).modules!.heartbeat).toBe(false);
    const full = {
      statePath: 'data/heartbeat.json',
      defaults: { intervalSeconds: 7200, paused: false, message: 'check in', deliveryMode: 'silent' },
      importFrom: { configPath: 'heartbeat-config.json', remindersPath: 'heartbeat-reminders.json' },
      tickCommand: './what-ended.sh',
    };
    expect(validateRecipe(recipe(full)).modules!.heartbeat).toEqual(full);
  });

  test('refuses an unknown key at each level, naming the keys it takes', () => {
    expect(() => validateRecipe(recipe({ interval: 60 }))).toThrow(
      'Recipe modules.heartbeat has unknown key "interval"; it takes statePath, defaults, importFrom and tickCommand.',
    );
    expect(() => validateRecipe(recipe({ defaults: { every: 60 } }))).toThrow(
      'Recipe modules.heartbeat.defaults has unknown key "every"; it takes intervalSeconds, paused, message and deliveryMode.',
    );
    expect(() => validateRecipe(recipe({ importFrom: { config: 'x' } }))).toThrow(
      'Recipe modules.heartbeat.importFrom has unknown key "config"; it takes configPath and remindersPath.',
    );
  });

  test('refuses a value agent-framework would read past, naming the key and what it must be', () => {
    const cases: Array<[unknown, string]> = [
      [{ defaults: { intervalSeconds: 30 } }, 'Recipe modules.heartbeat.defaults.intervalSeconds must be a number of seconds, 60 or more, got 30.'],
      [{ defaults: { deliveryMode: 'loud' } }, 'Recipe modules.heartbeat.defaults.deliveryMode must be "message" or "silent", got "loud".'],
      [{ defaults: { paused: 'no' } }, 'Recipe modules.heartbeat.defaults.paused must be true or false, got "no".'],
      [{ importFrom: { configPath: '' } }, 'Recipe modules.heartbeat.importFrom.configPath must be a non-empty string, got "".'],
      [{ statePath: 3 }, 'Recipe modules.heartbeat.statePath must be a non-empty string, got 3.'],
      ['on', 'Recipe modules.heartbeat must be true, false or an object'],
    ];
    for (const [heartbeat, message] of cases) {
      expect(() => validateRecipe(recipe(heartbeat))).toThrow(message);
    }
  });

  test('refuses the framework heartbeat beside heartbeat-mcpl, and keeps the server alone as before', () => {
    const server = { mcpServers: { heartbeat: { command: 'node', args: ['heartbeat-mcpl/dist/src/index.js', '--stdio'] } } };
    expect(() => validateRecipe(recipe(true, server))).toThrow('Recipe turns modules.heartbeat on and names mcpServers.heartbeat');
    expect(validateRecipe(recipe(false, server)).mcpServers!.heartbeat).toBeDefined();
    expect(validateRecipe({ name: 'x', agent: { systemPrompt: 's' }, ...server }).mcpServers!.heartbeat).toBeDefined();
  });
});

describe('heartbeat options for modules.heartbeat', () => {
  test('off or left out is none; on keeps its state in the install\'s data directory, across sessions', () => {
    expect(heartbeatOptionsFor(undefined, 'data')).toBeUndefined();
    expect(heartbeatOptionsFor(false, 'data')).toBeUndefined();
    expect(heartbeatOptionsFor(true, 'data')).toEqual({ statePath: resolve('data/heartbeat.json') });
  });

  test('paths are read from the install directory; the rest goes as written', () => {
    expect(heartbeatOptionsFor({
      statePath: 'state/heartbeat.json',
      defaults: { intervalSeconds: 3600 },
      importFrom: { configPath: 'old/heartbeat-config.json' },
    }, 'data')).toEqual({
      statePath: resolve('state/heartbeat.json'),
      defaults: { intervalSeconds: 3600 },
      importFrom: { configPath: resolve('old/heartbeat-config.json') },
    });
  });

  test('heartbeat-mcpl is known by its id, a heartbeat tool prefix, or the command that runs it', () => {
    expect(isHeartbeatMcpl({ id: 'heartbeat' })).toBe(true);
    expect(isHeartbeatMcpl({ id: 'hb', toolPrefix: 'mcpl--heartbeat' })).toBe(true);
    expect(isHeartbeatMcpl({ id: 'hb', toolPrefix: 'heartbeat' })).toBe(true);
    expect(isHeartbeatMcpl({ id: 'ticks', command: 'node', args: ['/opt/heartbeat-mcpl/dist/src/index.js', '--stdio'] })).toBe(true);
    expect(isHeartbeatMcpl({ id: 'discord', command: 'node', args: ['discord-mcpl/dist/index.js'] })).toBe(false);
  });

  test("a heartbeat-mcpl from the server file or the agent's overlay is left out beside it, named", () => {
    const lines: string[] = [];
    const kept = withoutHeartbeatMcpl([
      { id: 'discord', command: 'node' },
      { id: 'hb', command: 'node', args: ['heartbeat-mcpl/dist/src/index.js', '--stdio'] },
    ], (line) => lines.push(line));
    expect(kept.map((s) => s.id)).toEqual(['discord']);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('the MCPL server "hb" (heartbeat-mcpl');
  });
});

describe('modules.heartbeat.tickCommand', () => {
  const brought = (text: string) => `<tick_input>\n${text}\n</tick_input>`;
  const runs = (pid: number) => { try { return process.kill(pid, 0); } catch { return false; } };

  test("what it prints is each tick's tickInput, cut to 1,500 characters and never inside an emoji; printing nothing brings nothing", async () => {
    const options = heartbeatOptionsFor({ tickCommand: 'echo " 2 jobs ended "' }, 'data') as { tickInput(): Promise<string> };
    expect(await options.tickInput()).toBe(brought('2 jobs ended'));
    expect(await tickInput("printf 'x%.0s' $(seq 1499); printf '🙂🙂'")).toBe(brought('x'.repeat(1499)));
    expect(await tickInput('true')).toBeUndefined();
  });

  test('it has no input to wait for, and none of the host\'s keys', async () => {
    process.env.ZZ_API_KEY = 'zz-secret';
    try {
      expect(await tickInput('read line; echo "$HOME, ${ZZ_API_KEY-no key}"')).toBe(brought(`${process.env.HOME}, no key`));
    } finally {
      delete process.env.ZZ_API_KEY;
    }
  });

  test('a failure rejects with how it ended, whatever it printed', async () => {
    await expect(tickInput('echo half; echo /a/path >&2; exit 3')).rejects.toThrow(/^tickCommand ended with exit code 3$/);
    await expect(tickInput('kill -9 $$')).rejects.toThrow(/^tickCommand ended with SIGKILL$/);
  });

  test('one that runs over is ended with what it started, though it ignores SIGTERM', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'tick-command-')), 'pid');
    const start = Date.now();
    await expect(tickInput(`trap '' TERM; sleep 30 & echo $! > ${file}; wait`, 1_000)).rejects.toThrow(/^tickCommand ran over 1 s$/);
    expect(Date.now() - start).toBeLessThan(4_000);
    const pid = Number(readFileSync(file, 'utf8'));
    for (let i = 0; i < 40 && runs(pid); i++) await Bun.sleep(50);
    expect(runs(pid)).toBe(false);
  });

  test('what a finished one leaves running stays, and doesn\'t hold up the tick', async () => {
    const start = Date.now();
    const pid = Number((await tickInput('sleep 30 & echo $!'))!.split('\n')[1]);
    expect(Date.now() - start).toBeLessThan(4_000);
    await Bun.sleep(300);
    expect(runs(pid)).toBe(true);
    process.kill(pid, 'SIGKILL');
  });
});
