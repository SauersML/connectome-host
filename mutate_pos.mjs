// The smallest plan by position, broken on purpose: the tests have to notice each. node mutate_pos.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const chosen = 'dist/src/adaptive/kv-unified-selective.js', bound = 'dist/src/adaptive/kv-unified-pareto.js';
const forest = 'dist/src/adaptive/kv-unified.js', terminal = 'dist/src/adaptive/kv-unified-terminal.js';
const wrong = {
  'writes each level one position too early': [forest, 'levels[index] = level;', 'levels[Math.max(0, index - 1)] = level;'],
  'leaves out the messages a summary may not cover': [forest, 'if (participants.count !== activeIds.length)', 'if (false)'],
  'takes a message without an entry for one at level 0': [terminal, 'if (this.levels[i] !== levels[i])', 'if (this.levels[i] !== Math.max(0, levels[i]))'],
  'compares all but the last message': [terminal, 'i < levels.length; i++)', 'i < levels.length - 1; i++)'],
  'passes the chosen plan on in the wrong order': [chosen, 'get: () => c.levels,', 'get: () => c.levels.slice().reverse(),'],
  'takes the level of the message after it for the bound': [bound, 'previous ? previous[i]', 'previous ? previous[i + 1]'],
  'never finds the smallest plan among the others': [terminal, 'if (levels.length !== this.levels.length)', 'if (true)'],
};
const tests = ['kv-unified', 'kv-unified-terminal', 'kv-unified-subtree', 'kv-unified-policy'].map((name) => `dist/test/adaptive/${name}.test.js`);
const red = () => [...spawnSync('node', ['--test', '--test-reporter=tap', ...tests], { encoding: 'utf8', maxBuffer: 2 ** 28 }).stdout.matchAll(/^\s*not ok \d+ - (.*)$/gm)].map((m) => m[1]);
const plain = red();
console.log(plain.length ? `THE TESTS ARE RED WITHOUT ANY MISTAKE, so nothing below counts: ${plain.join(' / ')}` : 'without a mistake the tests are green');
let missed = 0;
for (const [name, [file, from, to]] of Object.entries(wrong)) {
  const before = readFileSync(file, 'utf8');
  if (before.split(from).length !== 2) { console.log(`WRONG ON PURPOSE: ${name} | NOT TRIED, ${before.split(from).length - 1} places`); missed++; continue; }
  writeFileSync(file, before.replace(from, to));
  const seen = red();
  if (!seen.length) missed++;
  console.log(`WRONG ON PURPOSE: ${name} | ${seen.length ? `red: ${seen.slice(0, 3).join(' / ')}` : 'GREEN'}`);
  writeFileSync(file, before);
}
console.log(missed ? `${missed} wrong versions passed the tests` : 'every wrong version turned the tests red');
