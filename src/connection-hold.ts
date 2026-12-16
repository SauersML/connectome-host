import type { ProviderHold } from './quota-meter.js';

/** The turn's own quick retries come first: the hold begins at this failure in a row. */
const HOLD_FROM = 3;
const SHORTEST_GAP_MS = 2 * 60_000;
/** The framework holds no longer than this at once. */
const LONGEST_GAP_MS = 10 * 60_000;
const TELL_AFTER_MS = 10 * 60_000;
/** A failure that comes later than this after the last one's gap isn't the same outage. */
const SAME_OUTAGE_MS = 5 * 60_000;
/** The connection stood and broke, so the call may have been answered in part, and paid for. */
const BROKE_LATER = new Set(['econnreset', 'connectionreset', 'epipe', 'econnaborted', 'und_err_socket', 'connectionclosed']);

export const NO_CONNECTION = 'no connection to the model provider';

function codesOf(error: unknown, depth = 0): string[] {
  if (typeof error !== 'object' || error === null || depth > 4) return [];
  const { code, rawError, cause } = error as { code?: unknown; rawError?: unknown; cause?: unknown };
  return [String(code).toLowerCase(), ...codesOf(rawError ?? cause, depth + 1)];
}

/**
 * `hold` is a `providerHold` for calls that reach no server: it tries again for
 * as long as that lasts, after a tenth of the time it has lasted (2 to 10
 * minutes). The framework's own re-sends (2, 8 and 32 minutes) end after 42,
 * which leaves the message unanswered. `reached` says that a call got through.
 * `tell` is called once per outage, when it has lasted ten minutes.
 */
export function connectionHold(
  tell: (agentName: string, message: string) => void,
  { now = Date.now, shortestMs = SHORTEST_GAP_MS }: { now?: () => number; shortestMs?: number } = {},
): { hold: (error: Error, agentName: string) => ProviderHold | undefined; reached: (agentName: string) => void } {
  const outages = new Map<string, { since: number; at: number; holdMs: number; failures: number; told: boolean; error: Error }>();
  const reasonOf = (since: number) => `${NO_CONNECTION} since ${new Date(since).toISOString()}`;
  return {
    hold(error, agentName) {
      const last = outages.get(agentName);
      // The framework asks again with the same error when a hold ends: time for the next try.
      if (last?.error === error) return undefined;
      const { type, httpStatus } = error as { type?: unknown; httpStatus?: unknown };
      if (type !== 'network' || httpStatus !== undefined || codesOf(error).some((code) => BROKE_LATER.has(code))) {
        outages.delete(agentName);
        return undefined;
      }
      const at = now();
      const outage = last && at - last.at < last.holdMs + SAME_OUTAGE_MS ? { ...last, at, error, failures: last.failures + 1 }
        : { since: at, at, holdMs: 0, failures: 1, told: false, error };
      outages.set(agentName, outage);
      if (outage.failures < HOLD_FROM) return undefined;
      outage.holdMs = Math.min(LONGEST_GAP_MS, Math.max(shortestMs, Math.round((at - outage.since) / 10)));
      if (!outage.told && at - outage.since >= TELL_AFTER_MS) {
        outage.told = true;
        tell(agentName, `${reasonOf(outage.since)}; trying again by itself, at most ${LONGEST_GAP_MS / 60_000} minutes apart`);
      }
      return { holdMs: outage.holdMs, reason: reasonOf(outage.since) };
    },
    reached(agentName) {
      const outage = outages.get(agentName);
      if (outage?.holdMs) console.error(`[provider-cooldown] agent=${agentName} ${reasonOf(outage.since)} is over, after ${outage.failures} failed calls`);
      outages.delete(agentName);
    },
  };
}
