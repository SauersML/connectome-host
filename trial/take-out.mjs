// Takes each part of the repair out of the built framework in turn and says which tests fail without it.
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const file = 'dist/src/framework.js';
const whole = readFileSync(file, 'utf8');
const parts = [
  ['the note at the stop', 'this.noteStoppedTurn(agentName, routing);', ';'],
  ['residents only', 'if (!this.registry.untargetedRecipients().includes(agentName))\n            return;\n        const told', 'const told'],
  ['not again after that wake', "if (told && (told.again || gotPartway(routing) || (state && 'stream' in state && state.stream)))", 'if (false)'],
  ['not a third time', 'told.again || ', ''],
  ['once more if nothing was sent', "if (told && (told.again || gotPartway(routing) || (state && 'stream' in state && state.stream)))", 'if (told)'],
  ['a completed turn ends the mark', 'this.toldOfStop.delete(name);', ';'],
  ['a completed turn removes a note', 'this.writeStoppedTurn(name, undefined);', ';'],
  ['the note is used up', 'this.writeStoppedTurn(agent.name, undefined);', ';'],
  ['told once in a run', 'this.stoppedTurns.delete(agent.name);', ';'],
  ['told once over two stops', 'if (turn.again)', 'if (false)'],
  ['the channel', 'channelId: channel.channelId, channelServerId: channel.serverId, addressed: true }', '}'],
  ['ahead of chatter elsewhere', 'channelServerId: channel.serverId, addressed: true }', 'channelServerId: channel.serverId }'],
  ["a heartbeat's stays one", 'addressed: true } : {}),\n            ...this.heartbeatTurnMark(routing),', 'addressed: true } : {}),'],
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
