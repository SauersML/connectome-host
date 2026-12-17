// The 600 random histories of the planner's own tests, solved by main-src and src with the short proof switched on: is every number the same to the last bit?
// bun seeds_judge.mjs
const load = (tree, file) => import(`${process.cwd()}/${tree}/${file}.ts`);
const { seededPolicyFixture } = await load('test', 'adaptive/harness');
const [main, mine] = await Promise.all(['main-src', 'src'].map(async (tree) => ({
  Forest: (await load(tree, 'adaptive/kv-unified')).CanonicalSummaryForest, Solver: (await load(tree, 'adaptive/kv-unified-pareto')).ParetoKvUnifiedPolicySolver })));
// JSON writes every finite number so that it reads back as the same bits; the rest is named.
const text = (value) => JSON.stringify(value, (_, v) => (typeof v === 'number' && !Number.isFinite(v) ? String(v) : Object.is(v, -0) ? '-0' : v));
const facts = ({ Forest, Solver }, { inputs, options }, more, reuse) => {
  try {
    const r = new Solver(inputs, new Forest(inputs, { preserveGapBearingSummaries: true })).solve({ ...options, ...more, reuse, hysteresisCertificate: true });
    if (!r.feasible) return { text: text(r), held: false };
    return { held: !!r.certificate, text: text([r.certificate ?? null, r.cacheFloor, r.continuityFloor, r.propagation ?? null, r.enumeration, [...r.selected.frontier],
      r.selected.layout.units, r.candidates.map((c) => [c.renderedTokens, c.fidelityLoss, c.continuityLoss, c.cacheChurn, c.budgetPenalty, c.score])]) };
  } catch (e) { return { text: `${e.name}: ${e.message}`, held: false }; }
};
let solved = 0, held = 0, different = 0;
for (let seed = 1; seed <= 600; seed++) for (const adoptEpsilon of [5, 50, 100_000]) {
  const fixture = seededPolicyFixture(seed, seed % 2 === 0, seed % 3 === 0), a = {}, b = {};
  // Every message presented as in the last layout too: otherwise a stale entry ends most proofs before the first pass.
  const { forest, prior } = fixture, leaves = new Map(fixture.inputs.chunks.map((chunk) => {
    const level = prior.frontier.get(chunk.id) ?? 0, leaf = forest.leaf(chunk.id);
    return [chunk.id, { level, repHash: leaf.repHashes[leaf.availableLevels.indexOf(level)], lastChangedSeq: 1 }];
  }));
  for (const more of [{ adoptEpsilon }, { adoptEpsilon, presentation: { currentSeq: 5, leaves }, currentImmutablePrefixHash: 'same' }]) for (let k = 0; k < 2; k++) {
    const x = facts(main, fixture, more, a), y = facts(mine, fixture, more, b);
    solved++; held += x.held ? 1 : 0;
    if (x.text !== y.text && different++ < 5) console.log(`DIFFERENT, seed ${seed}, tolerance ${adoptEpsilon}\n  main ${x.text.slice(0, 400)}\n  mine ${y.text.slice(0, 400)}`);
  }
}
console.log(`SEEDS solved ${solved}, proof held ${held}, different ${different}`);
process.exitCode = different || held < 300 ? 1 : 0;
