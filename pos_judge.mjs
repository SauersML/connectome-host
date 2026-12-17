// Is the column form main's search to the last bit? bun cols_judge.mjs <first history> <minutes> [compiles]
// main-src is main's source, src the changed one. Same made-up histories, every number of the result compared.
const [first = '1', minutes = '4', compiles = '40'] = process.argv.slice(2);
const load = (tree, file) => import(`${process.cwd()}/${tree}/${file}.ts`);
const { MockChronicle } = await load('test', 'adaptive/harness');
const [{ CanonicalSummaryForest }, { renderLayout }, { SummaryTree }] = await Promise.all(['kv-unified', 'render-offsets', 'summary-tree'].map((f) => load('main-src', `adaptive/${f}`)));
const [main, mine] = await Promise.all(['main-src', 'src'].map(async (t) => (await load(t, 'adaptive/strategies/kv-unified')).KvUnifiedStrategy));

/** One growing history. Between compiles: new messages, new and merged summaries, and at random an edit, a removal, pins of each
 * kind, a lock, a picture dropped from an old message, new recall costs, a moved token multiplier, a changed prefix. */
function* history(seed, count) {
  let state = seed * 2654435761 >>> 0 || 1;
  const random = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32), below = (n) => Math.floor(random() * n);
  const made = new MockChronicle({ recallPairTokens: 40, mergeThreshold: 3 });
  const size = 3 + below(6), base = new Map(), recall = new Map(), picture = new Set();
  let list = made.chunks, factor = 1, number = 0;
  const append = () => {
    const chunk = made.addChunk({ id: `m${number++}`, rawTokens: 0 });
    base.set(chunk.id, 20 + below(200));
    if (random() < 0.5) chunk.salience = random();
    if (random() < 0.1) picture.add(chunk.id);
  };
  for (let k = 40 + below(400); k > 0; k--) append();
  const policy = {
    alpha: 0.7, budgetLowRatio: 0.6, budgetHighRatio: 0.85, budgetUnderLambda: 1_000, budgetOverLambda: 4_000,
    cacheLambda: seed % 2 ? 100 : 1, cacheScale: 500, cacheReadPrice: 0.1, cacheWritePrice: 2,
    continuityLambda: seed % 2 ? 100 : 1, continuityScale: 500, continuityRecencyHalfLifeTokens: 900, continuityRecencyFloor: 0.2,
    continuityStableHalfLife: 5, continuityStableFloor: 0.25, ageBandSteps: 4,
  };
  const fine = seed % 12 === 7, cell = fine ? 20 : [200, 400, 200, 300][seed % 4], grid = { tokenBucketSize: cell, continuityBucketSize: cell, fidelityBucketSize: 2 * cell, labelCeiling: fine ? 2_000 : [20_000, 3_000, 300][seed % 3] };
  const wall = 2_000 + below(4_000), adoptEpsilon = [10, 200, 1_000][Math.floor(seed / 2) % 3];
  const mergeUp = () => {
    const at = new Map(list.map((c, i) => [c.id, i]));
    const start = (s) => Math.min(...s.sourceIds.map((id) => (s.sourceLevel === 0 ? at.get(id) ?? Infinity : start(made.summaries.get(id)))));
    for (let level = 1; level < 8; level++) {
      const open = [...made.summaries.values()].filter((s) => s.level === level && !s.parentId).sort((a, b) => start(a) - start(b));
      while (open.length >= 3) made.produceUpper(level + 1, open.splice(0, 3).map((s) => s.id));
    }
  };
  let presentation, cache;
  for (let compile = 0; compile < count; compile++) {
    const events = [];
    for (let k = below(5); k >= 0; k--) append();
    const open = list.filter((c) => !c.l1Id);
    while (open.length >= size + 6) made.produceL1(open.splice(0, size).map((c) => c.id));
    if (random() < 0.4) mergeUp();
    const event = random(), at = below(list.length), some = list[at];
    if (event < 0.08) { base.set(some.id, 20 + below(300)); events.push('edit'); }
    else if (event < 0.16 && list.length > 12) {
      const siblings = some.l1Id ? list.filter((c) => c.l1Id === some.l1Id).length : 2;
      if (siblings > 1 && at > 0 && at < list.length - 3) { list.splice(at, 1); events.push('removal'); }
    } else if (event < 0.24) {
      const to = Math.min(list.length, at + 1 + below(8)), kind = below(4);
      for (const c of list.slice(at, to)) {
        c.pinned = kind === 0; c.pinLevel = kind === 1 ? 1 + below(2) : undefined; c.pinMaxLevel = kind === 2 ? 1 + below(2) : undefined; c.lockedByAgent = false;
      }
      events.push(['raw pin', 'level pin', 'pin up to a level', 'unpin'][kind]);
    } else if (event < 0.28 && !some.pinned && some.pinLevel === undefined && some.pinMaxLevel === undefined) {
      some.lockedByAgent = !some.lockedByAgent; events.push('lock');
    } else if (event < 0.34) {
      const old = [...picture][below(picture.size)];
      if (old !== undefined) { picture.delete(old); base.set(old, 20); events.push('picture'); }
    } else if (event < 0.4) { factor = 0.7 + random() * 0.7; events.push('multiplier'); }
    else if (event < 0.46) for (const id of made.summaries.keys()) if (random() < 0.3) recall.set(id, 20 + below(60));
    list.forEach((c, i) => { c.sequence = i; c.rawTokens = Math.max(1, Math.round(base.get(c.id) * factor)); c.currentResolution = presentation?.leaves.get(c.id)?.level ?? 0; });
    const head = list[0], tail = list.slice(-2);
    const inputs = {
      chunks: list.map((c) => ({ ...c })), summaries: new Map(made.summaries),
      recallPairTokens: new Map([...made.summaries.keys()].map((id) => [id, Math.max(1, Math.round((recall.get(id) ?? 40) * factor))])),
      headTokens: head.rawTokens, tailTokens: tail[0].rawTokens + tail[1].rawTokens,
      headChunkIds: new Set([head.id]), tailChunkIds: new Set(tail.map((c) => c.id)),
    };
    const frontier = yield {
      inputs, events, maxTokens: random() < 0.1 ? wall * 0.8 : random() < 0.1 ? wall * 1.5 : wall,
      options: {
        policy, adoptEpsilon, ...grid,
        treeifyNonContiguousSummaries: false, preserveGapBearingSummaries: false, hysteresisCertificate: true,
        latentDemand: { mergeThreshold: 3, fallbackRecallTokens: 40, maxCandidates: 8, mode: 'joint' },
        ...(presentation ? { presentation } : {}), ...(cache ? { cache } : {}), currentImmutablePrefixHash: random() < 0.1 ? 'changed' : 'prefix',
      },
    };
    if (!frontier || random() < 0.1) continue;
    const before = presentation, currentSeq = (before?.currentSeq ?? 0) + 1;
    presentation = { currentSeq, leaves: new Map(new CanonicalSummaryForest(inputs, {}).orderedLeaves().map((leaf) => {
      const level = frontier.get(leaf.id) ?? 0, repHash = leaf.repHashes[leaf.availableLevels.indexOf(level)], entry = before?.leaves.get(leaf.id);
      return [leaf.id, entry && entry.level === level && entry.repHash === repHash ? entry : { level, repHash, lastChangedSeq: currentSeq }];
    })) };
    const layout = renderLayout(inputs, new SummaryTree(inputs), frontier), units = layout.units.length;
    cache = { immutablePrefixHash: 'prefix', layout, markers: [Math.ceil(units / 2), units].map((unitIndex) => ({ unitIndex, offset: layout.units[unitIndex]?.offset ?? layout.totalTokens })) };
  }
}



const took = { main: 0, mine: 0 };
let longest = 0;
const solve = (name, Strategy, step, reuse, hysteresisCertificate) => {
  const strategy = new Strategy({ ...step.options, hysteresisCertificate, reuse });
  const start = performance.now();
  let solution = null, error = '';
  try { solution = strategy.solve(step.inputs, { totalBudget: step.maxTokens, targetBudget: step.maxTokens, slack: 0 }); } catch (e) { error = `${e.name}: ${e.message}`; }
  const ms = performance.now() - start;
  took[name] += ms; longest = Math.max(longest, ms);
  const r = strategy.lastResult, facts = { error };
  if (solution) Object.assign(facts, { cut: step.inputs.chunks.map((c) => solution.frontier.get(c.id) ?? 0).join(''), requests: JSON.stringify(solution.produced), refused: String(solution.exhausted) });
  if (r?.feasible && r.selected.levels) reuse.forest.orderedLeaves().forEach((leaf, i) => { if (r.selected.frontier.get(leaf.id) !== r.selected.levels[i]) throw new Error(`the chosen plan differs by position ${i}`); });
  if (r?.feasible) Object.assign(facts, {
    layout: r.selected.layout.units.map((u) => `${u.kind} ${u.key} ${u.offset}`).join('|'),
    candidates: r.candidates.map((c) => [c.renderedTokens, c.cacheChurn, c.continuityLoss, c.fidelityLoss, c.budgetPenalty, c.score, ''].join('/')).join(' '),
    floors: `${r.cacheFloor} ${r.continuityFloor}`, counters: JSON.stringify(r.propagation ?? null), enumeration: JSON.stringify(r.enumeration),
  });
  const carried = r?.feasible && step.options.presentation ? r.candidates.find((c) => c.continuityLoss === 0 && c.cacheChurn === 0) : undefined;
  const gain = carried ? (carried.score - Math.min(...r.candidates.map((c) => c.score))) / step.options.adoptEpsilon : null;
  return { gain, solution, facts, pool: r?.feasible ? r.candidates.length : 0, labels: r?.propagation?.labelsCreated ?? 0, error };
};
const before = (step) => step.inputs.chunks.map((c) => step.options.presentation.leaves.get(c.id)?.level ?? 0).join('');
const count = { histories: 0, compiles: 0, 'searched by both': 0, 'close calls made on purpose': 0, 'of them the plan changes': 0, 'of them the plan stays': 0, 'close calls (gain from 2/3 to 4/3 of the tolerance)': 0, 'of them just below': 0, 'of them just above': 0, 'ended with an error in both': 0, 'most candidates': 0, 'labels made': 0 }, differs = {}, errors = {};
let shown = 0;
// The smallest plan of the tree each strategy built, with its entries in order; and by position, where the version has it.
const smallest = (reuse) => {
  const least = reuse.forest?.minimumTokens();
  if (!least) return 'no tree';
  if (least.levels) reuse.forest.orderedLeaves().forEach((leaf, i) => { if ((least.frontier.get(leaf.id) ?? -1) !== least.levels[i]) throw new Error(`position ${i} and name disagree`); });
  return JSON.stringify([least.feasible, least.floorTokens, least.frontier ? [...least.frontier] : null]);
};
const end = performance.now() + Number(minutes) * 60_000;
for (let seed = Number(first); performance.now() < end; seed++) {
  count.histories++;
  const a = {}, b = {}, run = history(seed, seed % 12 === 7 ? 8 : Number(compiles));
  for (let next = run.next(), n = 0; !next.done && performance.now() < end; n++) {
    const step = next.value, proof = n % 4 === 0;
    const x = solve('main', main, step, a, proof), y = solve('mine', mine, step, b, proof);
    count.compiles++;
    x.facts.smallest = smallest(a); y.facts.smallest = smallest(b);
    if (x.labels) count['searched by both']++;
    if (x.labels && x.gain >= 2 / 3 && x.gain <= 4 / 3) { count['close calls (gain from 2/3 to 4/3 of the tolerance)']++; count[x.gain <= 1 ? 'of them just below' : 'of them just above']++; }
    if (x.error && y.error) { count['ended with an error in both']++; errors[x.error.slice(0, 60)] = (errors[x.error.slice(0, 60)] ?? 0) + 1; }
    count['most candidates'] = Math.max(count['most candidates'], x.pool);
    count['labels made'] += x.labels;
    for (const p of new Set([...Object.keys(x.facts), ...Object.keys(y.facts)])) if (x.facts[p] !== y.facts[p]) {
      differs[p] = (differs[p] ?? 0) + 1;
      if (shown++ < 6) console.log(`DIFFERENT, history ${seed}, compile ${n}, ${p}:\n  main ${String(x.facts[p]).slice(0, 300)}\n  mine ${String(y.facts[p]).slice(0, 300)}`);
    }
    // The same step with the tolerance beside the gain main found: a change is only just worth it, or only just not.
    if (x.labels && x.gain > 0) for (const share of [[0.7, 0.999], [1.001, 1.3], [0.9, 1.1]][n % 3]) {
      const near = { ...step, options: { ...step.options, adoptEpsilon: x.gain * step.options.adoptEpsilon / share } };
      const u = solve('main', main, near, a, false), v = solve('mine', mine, near, b, false);
      count['close calls made on purpose']++;
      const changed = u.facts.cut !== before(step);
      count[changed ? 'of them the plan changes' : 'of them the plan stays']++;
      for (const p of new Set([...Object.keys(u.facts), ...Object.keys(v.facts)])) if (u.facts[p] !== v.facts[p]) {
        differs[`close call: ${p}`] = (differs[`close call: ${p}`] ?? 0) + 1;
        if (shown++ < 6) console.log(`DIFFERENT IN A CLOSE CALL, history ${seed}, compile ${n}, ${p}`);
      }
    }
    next = run.next(!x.solution || x.solution.exhausted ? null : new Map(x.solution.frontier));
  }
}
console.log('COUNT', JSON.stringify(count), 'longest single plan in ms', Math.round(longest));
console.log('DIFFERS FROM MAIN', JSON.stringify(differs), 'errors', JSON.stringify(errors));
console.log('TIME IN MS', JSON.stringify(took));
