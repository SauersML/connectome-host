// Takes the longer list out in two ways and says which tests fail without it.
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const parts = [
  ['the list is passed on', 'src/index.ts', '    exhaustedTurnRearmMs: TURN_REARM_MS,\n', ''],
  ["the framework's own list instead", 'src/framework-error-policy.ts', '[...Array(10).fill(2 * 60_000), ...Array(16).fill(10 * 60_000), ...Array(9).fill(60 * 60_000)]', '[2 * 60_000, 8 * 60_000, 32 * 60_000]'],
];
let bad = 0;
for (const [name, file, from, to] of parts) {
  const whole = readFileSync(file, 'utf8');
  if (whole.split(from).length !== 2) { console.log(`PART ${name}: not found once`); bad++; continue; }
  writeFileSync(file, whole.replace(from, () => to));
  const run = spawnSync('bun', ['test', 'test/framework-error-policy.test.ts'], { encoding: 'utf8' });
  writeFileSync(file, whole);
  const failed = [...`${run.stdout}${run.stderr}`.matchAll(/^\(fail\) (.+?)(?: \[[\d.]+ms\])?$/gm)].map((m) => m[1]);
  console.log(`PART ${name}: ${failed.length} fail${failed.length ? `: ${failed.join(' | ')}` : ''}`);
  if (failed.length === 0) bad++;
}
process.exit(bad ? 1 : 0);
