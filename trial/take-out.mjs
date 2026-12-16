// Takes each part of the repair out of the built framework in turn and says which tests fail without it.
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const file = 'dist/src/framework.js';
const whole = readFileSync(file, 'utf8');
const parts = [
  ['the note at the stop', 'this.noteStoppedTurns()', 'undefined'],
  ['turns waiting to be sent again', '!isRearmed(request) || request.suppressProse', 'true'],
  ['residents only', 'number <= 2 && residents.includes(agentName)', 'number <= 2'],
  ['not a third time', 'number <= 2 && ', ''],
  ['once more', 'number <= 2 && ', 'number <= 1 && '],
  ['a completed turn starts over', 'this.takenUp.delete(name);', ';'],
  ['a completed turn removes a note', 'this.writeStoppedTurn(name);', ';'],
  ['no second line without an answer', 'if (!turn.told)', 'if (true)'],
  ['a second line after an answer', 'this.takenUp.has(agentName) && !gotPartway(routing) ? { told: true }', 'this.takenUp.has(agentName) ? { told: true }'],
  ['the note is used up', 'this.writeStoppedTurn(agent.name);', ';'],
  ['told once in a run', 'this.stoppedTurns.delete(agent.name);', ';'],
  ['the channel', 'channelId: channel.channelId, channelServerId: channel.serverId, addressed: true }', '}'],
  ['ahead of chatter elsewhere', 'channelServerId: channel.serverId, addressed: true }', 'channelServerId: channel.serverId }'],
  ["a heartbeat's stays one", 'addressed: true } : {}),\n                ...this.heartbeatTurnMark(routing),', 'addressed: true } : {}),'],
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
