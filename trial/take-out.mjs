// Takes each part of the repair out of the built framework in turn and says which tests fail without it.
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const file = 'dist/src/framework.js';
const whole = readFileSync(file, 'utf8');
const parts = [
  ['the note at the stop', 'this.noteStoppedTurn(agent.name, closes?.locus ?? closes?.triggerChannel);', ';'],
  ['only stop(), not a quiesce abandon', "if (kind === 'shutdown')\n                this.noteStoppedTurn(agent.name,", 'this.noteStoppedTurn(agent.name,'],
  ['not again after that wake', 'if (this.toldOfStop.has(agentName) || ', 'if ('],
  ['residents only', ' || !this.registry.untargetedRecipients().includes(agentName))', ')'],
  ['a completed turn ends the mark', 'this.toldOfStop?.delete(name);', ';'],
  ['the note is used up', 'delete notes[agent.name];', ''],
  ['told once', 'if (!this.stoppedTurns?.delete(agent.name))', 'if (!this.stoppedTurns?.has(agent.name))'],
  ['the channel', 'channelId: channel.channelId, channelServerId: channel.serverId, addressed: true }', '}'],
  ['ahead of chatter elsewhere', 'channelServerId: channel.serverId, addressed: true }', 'channelServerId: channel.serverId }'],
  ['the line', "], { system: true, kind: 'host-stopped' });", "].slice(1), { system: true, kind: 'host-stopped' });"],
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
