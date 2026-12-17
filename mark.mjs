// Makes a copy of the tree say when the short proof starts and ends, between the lines of Bun's clean-up log. For measuring only: node mark.mjs TREE
import { readFileSync, writeFileSync } from 'node:fs';
const file = `${process.argv[2]}/src/adaptive/kv-unified-pareto.ts`;
let text = readFileSync(file, 'utf8');
const line = '      const certified = certifyCarriedLayout(this.inputs, this.forest, options, evaluator);\n';
if (text.split(line).length !== 2) throw new Error('the call has moved');
text = text.replace(line, () => `      console.error('MARK proof starts');\n      const marked = performance.now();\n${line}      console.error(\`MARK proof ends after \${Math.round(performance.now() - marked)} ms\`);\n`);
writeFileSync(file, text);
