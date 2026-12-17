// Makes a copy of the tree say when the short proof starts and ends, between the lines of Bun's clean-up log, and how Bun has compiled it so far.
// For measuring only, Bun only: node mark.mjs TREE
import { readFileSync, writeFileSync } from 'node:fs';
const file = `${process.argv[2]}/src/adaptive/kv-unified-pareto.ts`;
let text = readFileSync(file, 'utf8');
const line = '      const certified = certifyCarriedLayout(this.inputs, this.forest, options, evaluator);\n';
if (text.split(line).length !== 2) throw new Error('the call has moved');
// console.error is caught by the program that runs this, so the marks go to the error stream directly.
text = text.replace(line, () => `      const compiled = () => \`optimized \${numberOfDFGCompiles(certifyCarriedLayout)}, thrown away \${reoptimizationRetryCount(certifyCarriedLayout)}, compile time \${Math.round(totalCompileTime(certifyCarriedLayout))}\`;
      writeSync(2, \`MARK proof starts | \${compiled()}\\n\`);
      const marked = performance.now(), evaluated = performance.now();
      evaluator();
      const set = performance.now() - evaluated;
${line}      writeSync(2, \`MARK proof ends after \${Math.round(performance.now() - marked)} ms, of it scoring setup \${Math.round(set)} | \${compiled()}\\n\`);
`);
writeFileSync(file, `import { writeSync } from 'node:fs';\nimport { numberOfDFGCompiles, reoptimizationRetryCount, totalCompileTime } from 'bun:jsc';\n${text}`);
