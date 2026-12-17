// The estimate from carried sums, broken on purpose: the tests have to notice each. node mutate_score.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const terminal = 'dist/src/adaptive/kv-unified-terminal.js', subtree = 'dist/src/adaptive/kv-unified-subtree.js';
const wrong = {
  'forgets what is new material': [terminal, ' - carried.extension', ''],
  'takes the prefix one unit too short': [terminal, 'cached[carried.matchedUnits]', 'cached[Math.max(0, carried.matchedUnits - 1)]'],
  'counts tokens up to the unit before the marker': [terminal, 'this.markerUnits.has(k) ? offset', 'this.markerUnits.has(k) ? offset - this.unitTokens[this.previousUnits[k - 1]]'],
  'forgets the markers in between': [terminal, ': cached[k - 1]', ': 0'],
  'adds up fractional token counts too': [terminal, 'if (!this.unitTokens.every(Number.isInteger))', 'if (false)'],
  'never walks, not even the accepted cut': [terminal, 'carried.continuity > 0', 'carried.continuity >= 0'],
  'takes every cut for the accepted one': [terminal, 'matchesPresentation: false, exact: refine', 'matchesPresentation: true, exact: refine'],
  'gives a cache cost without a cache': [terminal, 'cacheChurn: this.cacheRelevant ?', 'cacheChurn: true ?'],
  'mixes up the two losses': [terminal, 'nonnegativeSumInterval(carried.fidelity', 'nonnegativeSumInterval(carried.continuity'],
  'compares the tail before what is buffered': [subtree, 'let finished = this.flush(label, Number.POSITIVE_INFINITY)', 'let finished = label'],
  'compares the next tail unit before the last': [subtree, 'finished = this.flush(this.emit(finished, unit.kind, unit.key, unit.tokens, unit.extension, unit.sequence), Number.POSITIVE_INFINITY)', 'finished = this.emit(finished, unit.kind, unit.key, unit.tokens, unit.extension, unit.sequence)'],
  'always walks': [subtree, 'candidate.tokens, candidate.carried', 'candidate.tokens'],
  'forgets the leaves outside the middle': [subtree, 'continuity: continuity + outside', 'continuity'],
};
const tests = ['kv-unified-terminal', 'kv-unified-policy', 'kv-unified-subtree'].map((name) => `dist/test/adaptive/${name}.test.js`);
const red = () => [...spawnSync('node', ['--test', '--test-reporter=tap', ...tests], { encoding: 'utf8', maxBuffer: 2 ** 28 }).stdout.matchAll(/^\s*not ok \d+ - (.*)$/gm)].map((m) => m[1]);
const plain = red();
console.log(plain.length ? `THE TESTS ARE RED WITHOUT ANY MISTAKE, so nothing below counts: ${plain.join(' / ')}` : 'without a mistake the tests are green');
let missed = 0;
for (const [name, [file, from, to]] of Object.entries(wrong)) {
  const before = readFileSync(file, 'utf8');
  const places = typeof from === 'string' ? before.split(from).length - 1 : (before.match(from) ? 1 : 0);
  if (places !== 1) { console.log(`WRONG ON PURPOSE: ${name} | NOT TRIED, ${places} places`); missed++; continue; }
  writeFileSync(file, before.replace(from, to));
  const seen = red();
  writeFileSync(file, before);
  if (!seen.length) missed++;
  console.log(`WRONG ON PURPOSE: ${name} | ${seen.length ? `red: ${seen.slice(0, 3).join(' / ')}` : 'GREEN'}`);
}
process.exitCode = missed || plain.length ? 1 : 0;
