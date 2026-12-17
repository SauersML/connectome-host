// Every sample of a CPU profile in exactly one part of the planning step, and what is in none of them by name.  node parts.mjs FILE PLANS [rows]
import { readFileSync } from 'node:fs';
const [file, plans, rows = '25'] = process.argv.slice(2);
const profile = JSON.parse(readFileSync(file, 'utf8'));
const byId = new Map(profile.nodes.map((node) => [node.id, node])), parent = new Map(), own = new Map(profile.nodes.map((node) => [node.id, 0]));
for (const node of profile.nodes) for (const child of node.children ?? []) parent.set(child, node.id);
profile.samples.forEach((id, k) => own.set(id, own.get(id) + Math.max(0, profile.timeDeltas[k])));
const file_ = (node) => node.callFrame.url.split('/').at(-1), name = (node) => node.callFrame.functionName;
const label = (node) => `${name(node) || '(no name)'} ${file_(node)}:${node.callFrame.lineNumber + 1}`;
const planner = (node) => /^(kv-unified|picker\.|render-offsets|summary-tree)/.test(file_(node));
// The first rule that finds one of its functions on the way up from the sample decides; rules above win over rules below.
const rules = [
  ['scoring setup', ['TerminalPolicyEvaluator']],
  ['short proof', ['certifyCarriedLayout']],
  ['smallest plan and comparison', ['minimumTokens', 'hasLevels', 'sameFrontier']],
  ['error bound', ['approximationBound']],
  ['search setup', ['SubtreeMemoSolver']],
  ['combining', ['combine', 'prunePool', 'rawRun', 'emitTail']],
  ['final scoring', ['scoreBoundedCandidates', 'scorePreparedCandidates', 'estimate', 'candidate']],
  ['extending the tree', ['derive', 'extend', 'CanonicalSummaryForest', 'withLatent']],
];
const parts = new Map(), rest = new Map(), detail = new Map();
let total = 0, whatIf = 0;
const add = (map, key, micros) => map.set(key, (map.get(key) ?? 0) + micros);
for (const [id, micros] of own) {
  if (!micros) continue;
  const path = [];
  for (let at = id; at !== undefined; at = parent.get(at)) path.push(byId.get(at));
  if (!path.some(planner)) continue;
  total += micros;
  const names = new Set(path.filter(planner).map(name));
  if (names.has('rankLatentDemand') || names.has('rankJointLatentDemand') || names.has('demandBase')) whatIf += micros;
  let part = rules.find(([, functions]) => functions.some((f) => names.has(f)))?.[0];
  if (!part) {
    const inRun = path.some((node) => name(node) === 'run' && /^picker\./.test(file_(node)));
    const inSolve = path.some((node) => name(node) === 'solve' && /^kv-unified/.test(file_(node)));
    part = !inRun ? 'after the pick (layout, accepted levels)' : !inSolve ? 'handing the plan to the picker' : names.has('rankJointLatentDemand') || names.has('rankLatentDemand') ? 'choosing merges, without the parts above' : 'in no part';
    const up = path.slice(1).find((node) => planner(node) && label(node) !== label(path[0]));
    add(rest, `[${part}] ${label(path[0])} < ${up ? label(up) : '-'}`, micros);
  }
  add(parts, part, micros);
  if (process.env.DETAIL?.split(',').includes(part)) {
    const up = path.slice(1).find((node) => planner(node) && label(node) !== label(path[0]));
    add(detail, `[${part}] ${label(path[0])} < ${up ? label(up) : '-'}`, micros);
  }
}
const per = (micros) => (micros / 1e3 / Number(plans)).toFixed(0).padStart(6);
console.log(`PARTS ${per(total)} ms per plan over ${plans} plans, of it ${(100 * whatIf / total).toFixed(0)} % for the merges asked for`);
for (const [part, micros] of [...parts].sort((a, b) => b[1] - a[1])) console.log(`PARTS ${per(micros)} ms ${(100 * micros / total).toFixed(1).padStart(5)} %  ${part}`);
for (const [key, micros] of [...rest].sort((a, b) => b[1] - a[1]).slice(0, Number(rows))) console.log(`REST  ${per(micros)} ms  ${key}`);
// OUTSIDE=1: what does not run below the planner, by the outermost function of the package it runs under, and inside `compile` by its own name.
if (process.env.OUTSIDE) {
  const outer = new Map(), inner = new Map();
  for (const [id, micros] of own) {
    if (!micros) continue;
    const path = [];
    for (let at = id; at !== undefined; at = parent.get(at)) path.push(byId.get(at));
    if (path.some(planner)) continue;
    const ours = path.filter((node) => /\/(src|dist)\//.test(node.callFrame.url) && !/open-cost|shape/.test(node.callFrame.url));
    if (!ours.length) { add(outer, 'none of the package', micros); continue; }
    add(outer, label(ours.at(-1)), micros);
    if (ours.some((node) => /^(select|compile)/.test(name(node)))) add(inner, `${label(path[0])} < ${label(ours[0] === path[0] ? ours[1] ?? ours[0] : ours[0])}`, micros);
  }
  for (const [key, micros] of [...outer].sort((a, b) => b[1] - a[1]).slice(0, 14)) console.log(`OUTSIDE ${per(micros)} ms  ${key}`);
  for (const [key, micros] of [...inner].sort((a, b) => b[1] - a[1]).slice(0, 30)) console.log(`REQUEST ${per(micros)} ms  ${key}`);
}
for (const [key, micros] of [...detail].sort((a, b) => b[1] - a[1]).slice(0, 40)) console.log(`DETAIL ${per(micros)} ms  ${key}`);
