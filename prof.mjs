// Where a plan's time goes, from a CPU profile.  node prof.mjs FILE [rows]
import { readFileSync } from 'node:fs';
const [file, rows = '45'] = process.argv.slice(2);
const profile = JSON.parse(readFileSync(file, 'utf8'));
const byId = new Map(profile.nodes.map((node) => [node.id, node]));
const own = new Map(profile.nodes.map((node) => [node.id, 0]));
profile.samples.forEach((id, k) => own.set(id, own.get(id) + Math.max(0, profile.timeDeltas[k])));
const parent = new Map();
for (const node of profile.nodes) for (const child of node.children ?? []) parent.set(child, node.id);
const label = (node) => {
  const { functionName, url, lineNumber } = node.callFrame;
  return `${functionName || '(no name)'} ${url.split('/').at(-1)}:${lineNumber + 1}`;
};
// Only what runs below the planner; the made-up history around it is left out.
const chain = (id) => { const out = []; for (let at = id; at !== undefined; at = parent.get(at)) out.push(byId.get(at)); return out; };
const isPlanner = (node) => /^kv-unified/.test(node.callFrame.url.split('/').at(-1)) || /^picker\./.test(node.callFrame.url.split('/').at(-1));
const self = new Map(), whole = new Map();
let total = 0;
for (const [id, micros] of own) {
  if (!micros) continue;
  const path = chain(id);
  if (!path.some(isPlanner)) continue;
  total += micros;
  self.set(label(path[0]), (self.get(label(path[0])) ?? 0) + micros);
  for (const name of new Set(path.map(label))) whole.set(name, (whole.get(name) ?? 0) + micros);
}
const table = (title, map) => {
  console.log(`${title}, ${(total / 1e6).toFixed(1)} s below the planner in all`);
  for (const [name, micros] of [...map].sort((a, b) => b[1] - a[1]).slice(0, Number(rows))) {
    console.log(`${(micros / 1e3).toFixed(0).padStart(8)} ms ${(100 * micros / total).toFixed(1).padStart(5)} %  ${name}`);
  }
};
table('SELF', self);
table('WITH EVERYTHING BELOW', whole);
