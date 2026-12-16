// Takes each part of the repair out of the built framework in turn and says which tests fail without it.
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const file = 'dist/src/framework.js';
const whole = readFileSync(file, 'utf8');
const parts = [
  ['the note at the stop', 'this.noteStoppedTurns()', 'undefined'],
  ['turns waiting to be sent again', '!isRearmed(request) || request.suppressProse', 'true'],
  ['residents only', 'if (!residents.includes(agentName))', 'if (false)'],
  ['not a third time', '...(number > 2 ? { used: true } : {})', '...{}'],
  ['once more', '...(number > 2 ? { used: true } : {})', '...(number > 1 ? { used: true } : {})'],
  ['the line in the log', 'if (number > 2) {', 'if (false) {'],
  ['the message goes with the note', 'answers ?? before?.message', 'answers'],
  ['the count outlives the turn', 'this.writeStoppedTurn(agent.name, { ...turn, used: true });', 'this.writeStoppedTurn(agent.name);'],
  ['the count is read at the start', 'this.stoppedTurns.set(agentName, turn);\n                if (turn.used)\n                    continue;', 'if (turn.used)\n                    continue;\n                this.stoppedTurns.set(agentName, turn);'],
  ['a completed turn starts over', 'if (name && this.stoppedTurns)', 'if (false)'],
  ['no second line without an answer', 'if (!turn.told)', 'if (true)'],
  ['a second line after an answer', 'this.stoppedTurns.has(agentName) && !gotPartway(routing) ? { told: true }', 'this.stoppedTurns.has(agentName) ? { told: true }'],
  ['the note is used up', 'this.writeStoppedTurn(agent.name, { ...turn, used: true });', ';'],
  ['the channel', 'channelId: channel.channelId, channelServerId: channel.serverId, addressed: true }', '}'],
  ['ahead of chatter elsewhere', 'channelServerId: channel.serverId, addressed: true }', 'channelServerId: channel.serverId }'],
  ["a heartbeat's stays one", 'addressed: true } : {}),\n                    ...this.heartbeatTurnMark(routing),', 'addressed: true } : {}),'],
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
