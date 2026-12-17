// Deliberately wrong columns: the test and the comparison with main have to notice each. node mutate_cols.mjs <minutes per comparison>
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const on542 = readFileSync('src/adaptive/kv-unified-subtree.ts', 'utf8').includes('export function compareTraces');
const wrong = {
  'takes labels over the limit': ['if (own[T] + from[f + T] > maxTokens)', 'if (own[T] + from[f + T] > maxTokens + 40)'],
  'puts tokens into the wrong cell': ['Math.ceil(rows[r + T] / tBucket)', 'Math.floor(rows[r + T] / tBucket)'],
  'forgets the label with the most new material': ['4 * g + (cacheRelevant ? 4 : 3)', '4 * g + 3'],
  'decides ties by who came first': on542 ? ['compareTraces(this.label(a / ROW).trace, this.label(b / ROW).trace, indexOf)', '0']
    : ['(a === b ? 0 : signatureOf(a).localeCompare(signatureOf(b)))', '0'],
  'leaves the added part out of the error bound': ['rows[own + F] + Math.max(0, next[chosen + F]', 'Math.max(0, next[chosen + F]'],
  'mixes up the added parts after a pruning in between': ['(r) => delta[r / ROW]', '(r) => delta[0]'],
  'keeps the added parts of the composition before': ['if (deltas !== this.deltas)', 'if (this.deltas.length === 0)'],
  'empties the shared cells only after the ordering': ['for (const cell of cellOf)', 'const clear = () => { for (const cell of cellOf)', 'cells[cell] = 0;', 'cells[cell] = 0; };',
    'const next = new Float64Array(ROW * kept.length);', 'clear(); const next = new Float64Array(ROW * kept.length);'],
  'does not empty its cells': ['for (const cell of cellOf)', 'for (const cell of cellOf.slice(1))'],
};
let missed = 0;
const plain = spawnSync('node', ['--test', '--test-reporter=tap', 'dist/test/adaptive/kv-unified-label-pool.test.js'], { encoding: 'utf8' }).stdout;
console.log(/^not ok/m.test(plain) ? `THE TEST IS RED WITHOUT ANY MISTAKE, so nothing below counts:\n${plain.slice(0, 3000)}` : 'without a mistake the test is green');
for (const [name, places] of Object.entries(wrong)) {
  const files = ['src/adaptive/kv-unified-subtree.ts', 'dist/src/adaptive/kv-unified-subtree.js'], before = files.map((f) => readFileSync(f, 'utf8'));
  files.forEach((f, i) => {
    let text = before[i];
    for (let k = 0; k < places.length; k += 2) {
      if (text.split(places[k]).length !== 2) throw new Error(`${name}: ${text.split(places[k]).length - 1} places in ${f}`);
      text = text.replace(places[k], places[k + 1]);
    }
    writeFileSync(f, text);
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
