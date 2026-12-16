// Takes each part of the repair out of the built framework in turn and says which tests fail without it.
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const file = 'dist/src/framework.js';
const whole = readFileSync(file, 'utf8');
const parts = [
  ['the note at the stop', "if (kind === 'shutdown' && closes)", 'if (false)'],
  ['only stop(), not a quiesce abandon', "if (kind === 'shutdown' && closes)", 'if (closes)'],
  ['not again after that wake', 'if (this.wokenAfterStop.has(agentName) || ', 'if ('],
  ['residents only', ' || !this.registry.untargetedRecipients().includes(agentName))', ')'],
  ['a completed turn ends the mark', 'this.wokenAfterStop?.delete(name);', ';'],
  ['the notes are cleared', 'this.store.setStateJson(FRAMEWORK_STATE_ID, rest);', ';'],
  ['the channel', '...(channel ? { channelId: channel.channelId, channelServerId: channel.serverId } : { heartbeatTurn: true })', '...(channel ? {} : { heartbeatTurn: true })'],
  ['no channel, no speech', ': { heartbeatTurn: true })', ': {})'],
  ['the line', "], { system: true, kind: 'host-stopped' }, undefined, false);", "].slice(1), { system: true, kind: 'host-stopped' }, undefined, false);"],
];
let bad = 0;
for (const [name, from, to] of parts) {
  if (whole.split(from).length !== 2) {
    console.log(`PART ${name}: found ${whole.split(from).length - 1} times, not taken out`);
    bad++;
    continue;
  }
  writeFileSync(file, whole.replace(from, () => to));
  const run = spawnSync(process.execPath, ['--test', '--test-force-exit', '--test-timeout=60000', 'dist/test/wake-turn-cut-by-stop.test.js'], { encoding: 'utf8' });
  const failed = [...new Set([...run.stdout.matchAll(/✖ (.+?) \(/g)].map((m) => m[1]).filter((t) => t !== 'a turn that stop() cuts off'))];
  console.log(`PART ${name}: ${failed.length} fail${failed.length ? `: ${failed.join(' | ')}` : ''}`);
  if (failed.length === 0) bad++;
}
writeFileSync(file, whole);
process.exit(bad ? 1 : 0);
