// The shared leaf terms, broken on purpose: the tests have to notice each. node mutate_terms.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const terminal = 'dist/src/adaptive/kv-unified-terminal.js', policy = 'dist/src/adaptive/kv-unified-policy.js', strategy = 'dist/src/adaptive/strategies/kv-unified.js';
const wrong = {
  'takes the terms of another branch': [terminal, 'shared.source === source && ', ''],
  'takes the terms under another accepted plan': [terminal, 'shared.presentation === presentation && ', ''],
  ...Object.fromEntries(['alpha', 'ageBandSteps', 'continuityRecencyHalfLifeTokens', 'continuityRecencyFloor', 'continuityStableHalfLife', 'continuityStableFloor']
    .map((price) => [`does not look at ${price}`, [terminal, new RegExp(`(const prices = \\[[^\\]]*)policy\\.${price}\\b`), '$10']])),
  'never shares': [terminal, 'options.leafTerms.shared = terms', 'terms'],
  'what-ifs get no terms': [strategy, 'leafTerms: whatIf.leafTerms,', ''],
  'keeps the terms for the next compile': [strategy, 'this.leafTerms = {};\n        const penalty', 'const penalty'],
  'keeps a power though the exponent changed': [policy, 'b === base && e === exponent', 'b === base'],
  'reads tokens one leaf off': [terminal, 'this.unitTokens.set(terms.tokens, 1)', 'this.unitTokens.set(terms.tokens, 0)'],
  'takes new leaves for known ones': [terminal, 'this.unitExtension.set(terms.added, 1);', ''],
  'measures the age from the far end of the leaf': [terminal, 'age + chunk.rawTokens / 2', 'age + chunk.rawTokens'],
  'names a summary one off': [terminal, 'code - this.ids.length - 1;', 'code - this.ids.length - 2;'],
};
const tests = ['kv-unified-leaf-terms', 'kv-unified-terminal', 'kv-unified-policy', 'kv-unified-subtree'].map((name) => `dist/test/adaptive/${name}.test.js`);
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
