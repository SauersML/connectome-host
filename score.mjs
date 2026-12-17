// Counts what the final scoring walks, in a copy of the tree. For measuring only: node score.mjs TREE, then run with SCORE=file.
import { readFileSync, writeFileSync } from 'node:fs';
const file = `${process.argv[2]}/src/adaptive/kv-unified-subtree.ts`;
let text = readFileSync(file, 'utf8');
const once = (a, b) => { if (text.split(a).length !== 2) throw new Error(`${text.split(a).length - 1} places: ${a}`); text = text.replace(a, () => b); };
once("import type { ChunkId } from './folding-strategy.js';\n", "import { appendFileSync } from 'node:fs';\nimport type { ChunkId } from './folding-strategy.js';\n");
once('    this.lastStats = this.stats;\n', `    this.lastStats = this.stats;
    if (process.env.SCORE) {
      const nodes = new Set<TraceNode>();
      let actions = 0, integers = true;
      for (const label of labels) visitTrace(label.trace, () => { actions++; });
      const stack = labels.map((label) => label.trace);
      while (stack.length > 0) {
        const node = stack.pop();
        if (!node || nodes.has(node)) continue;
        nodes.add(node);
        stack.push(node.parent);
        if ('delta' in node) stack.push(node.delta);
      }
      for (const leaf of this.leaves) if (!Number.isInteger(leaf.rawTokens)) integers = false;
      for (const summary of forest.allSummaries()) if (!Number.isInteger(summary.recallTokens)) integers = false;
      appendFileSync(process.env.SCORE, JSON.stringify({ messages: this.leaves.length, candidates: terminal.length, actionsPerCandidate: Math.round(actions / Math.max(1, labels.length)),
        distinctNodes: nodes.size, exactly: evaluator.exactEvaluations, buffered: this.buffered, wholeTokens: integers, cacheRelevant: this.cacheRelevant, roots: forest.roots.length }) + '\\n');
    }
`);
writeFileSync(file, text);
