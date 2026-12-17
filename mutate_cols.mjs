// Deliberately wrong columns: the test and the comparison with main have to notice each. node mutate_cols.mjs <minutes per comparison>
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const wrong = {
  'takes labels over the limit': ['if (total > maxTokens)', 'if (total > maxTokens + 40)'],
  'puts tokens into the wrong cell': ['Math.ceil(tokens[i] / tBucket)', 'Math.floor(tokens[i] / tBucket)'],
  'forgets the label with the most new material': ['r < (cacheRelevant ? 4 : 3)', 'r < 3'],
  'decides ties by who came first': ['signatureOf(a).localeCompare(signatureOf(b))', '0'],
  'leaves the added part out of the error bound': ['own.fidelity + (d < 0 ? 0 : added[d + 2])', 'own.fidelity'],
  'does not empty its cells': ['for (const cell of cellOf)', 'for (const cell of cellOf.slice(1))'],
};
let missed = 0;
const plain = spawnSync('node', ['--test', '--test-reporter=tap', 'dist/test/adaptive/kv-unified-label-pool.test.js'], { encoding: 'utf8' }).stdout;
console.log(/^not ok/m.test(plain) ? `THE TEST IS RED WITHOUT ANY MISTAKE, so nothing below counts:\n${plain.slice(0, 3000)}` : 'without a mistake the test is green');
for (const [name, [from, to]] of Object.entries(wrong)) {
  const files = ['src/adaptive/kv-unified-subtree.ts', 'dist/src/adaptive/kv-unified-subtree.js'], before = files.map((f) => readFileSync(f, 'utf8'));
  files.forEach((f, i) => {
    if (before[i].split(from).length !== 2) throw new Error(`${name}: ${before[i].split(from).length - 1} places in ${f}`);
    writeFileSync(f, before[i].replace(from, to));
  });
  const run = spawnSync('node', ['--test', '--test-reporter=tap', 'dist/test/adaptive/kv-unified-label-pool.test.js'], { encoding: 'utf8' }).stdout;
  const red = /^not ok/m.test(run);
  const judge = spawnSync('bun', ['cols_judge.mjs', '1', process.argv[2] ?? '0.3'], { encoding: 'utf8' });
  const differs = /DIFFERS FROM MAIN (\{.*?\})/.exec(judge.stdout)?.[1] ?? `ended early: ${judge.stderr.slice(-200)}`;
  if (!red) missed++;
  console.log(`WRONG ON PURPOSE: ${name} | test ${red ? 'red' : 'GREEN'} | comparison with main: ${differs === '{}' ? 'no difference' : differs}`);
  files.forEach((f, i) => writeFileSync(f, before[i]));
}
console.log(missed ? `${missed} wrong versions passed the test` : 'every wrong version turned the test red');
