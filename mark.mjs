// Makes a copy of the tree say how long each short proof took and in which of Bun's stages its code ran: LLInt and Baseline are the slow ones,
// DFG and FTL the optimized ones. The scoring setup is built before, so it isn't counted. For measuring only, Bun only: node mark.mjs TREE
import { readFileSync, writeFileSync } from 'node:fs';
const file = `${process.argv[2]}/src/adaptive/kv-unified-pareto.ts`;
let text = readFileSync(file, 'utf8');
const line = '      const certified = certifyCarriedLayout(this.inputs, this.forest, options, evaluator);\n';
if (text.split(line).length !== 2) throw new Error('the call has moved');
// console.error is caught by the program that runs this, so the marks go to the error stream directly.
text = text.replace(line, () => `      evaluator();
      let certified: ReturnType<typeof certifyCarriedLayout> = null, proofMs = 0;
      const seen = profile(() => {
        const marked = performance.now();
        certified = certifyCarriedLayout(this.inputs, this.forest, options, evaluator);
        proofMs = performance.now() - marked;
      }, 1000);
      const stage = (name: string) => (new RegExp(name + ':\\\\s+(\\\\d+)').exec(String(seen.bytecodes)) ?? [])[1] ?? '?';
      writeSync(2, \`MARK proof \${Math.round(proofMs)} ms | samples LLInt \${stage('LLInt')} Baseline \${stage('Baseline')} DFG \${stage('DFG')} FTL \${stage('FTL')} | \${certified ? 'held' : 'did not hold'}\\n\`);
`);
writeFileSync(file, `import { writeSync } from 'node:fs';\nimport { profile } from 'bun:jsc';\n${text}`);
