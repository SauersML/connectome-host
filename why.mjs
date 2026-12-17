// Makes the short proof in a copy of the tree say where it ended and how far it was from holding. For measuring only: node why.mjs TREE
import { readFileSync, writeFileSync } from 'node:fs';
const file = `${process.argv[2]}/src/adaptive/kv-unified-certificate.ts`;
let text = readFileSync(file, 'utf8');
const from = text.indexOf('export function certifyCarriedLayout(');
const head = text.slice(0, from);
let body = text.slice(from), at = 0;
body = body.replace(/return null;/g, () => `return ((globalThis as any).why = { ...((globalThis as any).why ?? {}), exit: ${++at} }, null);`);
const once = (a, b) => { if (body.split(a).length !== 2) throw new Error(`${body.split(a).length - 1} places: ${a}`); body = body.replace(a, () => b); };
once('  const epsilon = options.adoptEpsilon ?? 0;\n', '  const epsilon = options.adoptEpsilon ?? 0;\n  (globalThis as any).why = {};\n');
once('  if (candidates.length === 0) ', '  if (candidates.length === 0) (globalThis as any).why = { doesNotFit: true };\n  if (candidates.length === 0) ');
once('    if (scored.selected.score - (bestBound + rewriteFloor) <= epsilon) {\n',
  `    // The linear minimum is a real plan too: what it scores in loss + budget is the least the best plan can be better by.
    const real = linearCost - slope * linearTokens + budgetPenalty(linearTokens, options.maxTokens, policy);
    const seen = (globalThis as any).why;
    (globalThis as any).why = { kept: Math.round(scored.selected.score), distance: Math.round(scored.selected.score - bestBound), tolerance: epsilon, passes: pass,
      realGain: Math.round(Math.max(seen.realGain ?? -Infinity, linearTokens <= options.maxTokens ? scored.selected.score - real : -Infinity)) };
    if (scored.selected.score - (bestBound + rewriteFloor) <= epsilon) {
`);
writeFileSync(file, head + body);
console.log(`${at} exits, each says its number; the last one is "the bound stayed further away than the tolerance"`);
