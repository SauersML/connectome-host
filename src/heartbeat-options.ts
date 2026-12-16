/**
 * agent-framework's heartbeat options (`FrameworkConfig.heartbeat`) for a
 * recipe's `modules.heartbeat`: off unless the recipe turns it on.
 *
 * The heartbeat is the agent's across sessions, as heartbeat-mcpl's state
 * was, so its state file defaults to the install's data directory
 * (`{dataDir}/heartbeat.json`), not a session's store: a new or switched
 * session reads the same schedule and reminders, and doesn't import
 * heartbeat-mcpl's files again. Paths the recipe gives are read relative to
 * the install directory, as the host reads its other files. validateRecipe
 * has checked the rest, which is passed on as written.
 */
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import type { RecipeModules } from './recipe.js';

/** The value for FrameworkConfig.heartbeat, or undefined when the recipe leaves the heartbeat off. */
export function heartbeatOptionsFor(heartbeat: RecipeModules['heartbeat'], dataDir: string): Record<string, unknown> | undefined {
  if (heartbeat === undefined || heartbeat === false) return undefined;
  const h = heartbeat === true ? {} : heartbeat;
  const from = h.importFrom;
  const command = h.tickCommand;
  return {
    statePath: resolve(h.statePath ?? resolve(dataDir, 'heartbeat.json')),
    ...(h.defaults !== undefined ? { defaults: { ...h.defaults } } : {}),
    ...(from !== undefined ? {
      importFrom: {
        ...(from.configPath !== undefined ? { configPath: resolve(from.configPath) } : {}),
        ...(from.remindersPath !== undefined ? { remindersPath: resolve(from.remindersPath) } : {}),
      },
    } : {}),
    ...(command !== undefined ? { tickInput: () => tickInput(command) } : {}),
  };
}

/** What the command gets of the host's environment: none of its keys. */
const TICK_ENV = /^(PATH|HOME|USER|LOGNAME|SHELL|TMPDIR|TZ|LANG|LC_\w+)$/;

/**
 * What `modules.heartbeat.tickCommand` prints, as a tick brings it. It rejects when the command fails or runs over the
 * limit, for agent-framework to log. One that runs over is ended with all it started; what a finished one left running stays.
 */
export function tickInput(command: string, limit = 20_000): Promise<string | undefined> {
  return new Promise((done, fail) => {
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => TICK_ENV.test(name)));
    const child = spawn('/bin/sh', ['-c', command], { detached: true, stdio: ['ignore', 'pipe', 'ignore'], env });
    let out = '';
    // Bun gives a child it couldn't start for want of file handles no stdout.
    child.stdout?.setEncoding('utf8').on('data', (chunk: string) => { if (out.length < 10_000) out += chunk; });
    const end = () => { try { process.kill(-child.pid!, 'SIGKILL'); } catch { /* It has ended. */ } };
    const settle = (why?: string) => {
      clearTimeout(timer);
      process.off('exit', end);
      child.stdout?.destroy();
      if (why) return fail(new Error(`tickCommand ${why}`));
      const text = out.trim().slice(0, 1500).replace(/[\uD800-\uDBFF]$/, '');
      done(text ? `<tick_input>\n${text}\n</tick_input>` : undefined);
    };
    const timer = setTimeout(() => { end(); settle(`ran over ${limit / 1000} s`); }, limit);
    process.once('exit', end);
    child.once('error', (error) => settle(`couldn't start: ${error.message}`));
    child.once('exit', (code, signal) => {
      clearTimeout(timer);
      if (code !== 0) return settle(`ended with ${signal ?? `exit code ${code}`}`);
      // What it left running can hold its output open.
      const drained = setTimeout(() => settle(), 500);
      child.once('close', () => { clearTimeout(drained); settle(); });
    });
  });
}

/** Whether an MCPL server is heartbeat-mcpl, or names its tools as the heartbeat's: by its id, its tool prefix, or the command that runs it. */
export function isHeartbeatMcpl(server: { id: string; toolPrefix?: unknown; command?: unknown; args?: unknown }): boolean {
  if (server.id === 'heartbeat' || server.toolPrefix === 'heartbeat' || server.toolPrefix === 'mcpl--heartbeat') return true;
  const parts = [server.command, ...(Array.isArray(server.args) ? server.args : [])];
  return parts.some((part) => typeof part === 'string' && /heartbeat-mcpl/.test(part));
}

/**
 * The servers to connect beside the framework's heartbeat: heartbeat-mcpl
 * is left out, with a line naming it, since both would wake the agent and
 * agent-framework refuses the pair at create. A recipe can't name it beside
 * `modules.heartbeat` (validateRecipe); this catches one from
 * `mcpl-servers.json` or the agent's own overlay, which would otherwise keep
 * the host from starting.
 */
export function withoutHeartbeatMcpl<T extends { id: string }>(servers: T[], warn: (line: string) => void): T[] {
  return servers.filter((server) => {
    if (!isHeartbeatMcpl(server as T & { toolPrefix?: unknown; command?: unknown; args?: unknown })) return true;
    warn(`[heartbeat] modules.heartbeat is on, so the MCPL server "${server.id}" (heartbeat-mcpl, from mcpl-servers.json or `
      + 'the agent\'s overlay) is left out: both would wake the agent. Its schedule and reminders come along through '
      + 'modules.heartbeat.importFrom; remove the server to stop this line.');
    return false;
  });
}
