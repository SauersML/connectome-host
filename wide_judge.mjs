// Is the column form main's search to the last bit? bun cols_judge.mjs <first history> <minutes> [compiles]
// main-src is main's source, src (or MINE) the changed one. Same made-up histories, every number of the result compared.
const [first = '1', minutes = '4', compiles = '40'] = process.argv.slice(2);
const load = (tree, file) => import(`${process.cwd()}/${tree}/${file}.ts`);
const { MockChronicle } = await load('test', 'adaptive/harness');
const [{ CanonicalSummaryForest }, { renderLayout }, { SummaryTree }] = await Promise.all(['kv-unified', 'render-offsets', 'summary-tree'].map((f) => load('main-src', `adaptive/${f}`)));
const [main, mine] = await Promise.all(['main-src', process.env.MINE ?? 'src'].map(async (t) => (await load(t, 'adaptive/strategies/kv-unified')).KvUnifiedStrategy));

/** One growing history. Between compiles: new messages, new and merged summaries, and at random an edit, a removal, pins of each
 * kind, a lock, a picture dropped from an old message, new recall costs, a moved token multiplier, a changed prefix.
 * Drawn once per history: summaries with gaps (kept, or taken apart), how many messages head and tail hold, tail tokens
 * that belong to no message, token counts that are not whole. */
function* history(seed, count) {
  let state = seed * 2654435761 >>> 0 || 1;
  const random = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32), below = (n) => Math.floor(random() * n);
  const made = new MockChronicle({ recallPairTokens: 40, mergeThreshold: 3 });
  const size = 3 + below(6), base = new Map(), recall = new Map(), picture = new Set();
  let list = made.chunks, factor = 1, number = 0;
  const gaps = [null, null, 'preserveGapBearingSummaries', 'treeifyNonContiguousSummaries'][below(4)], forestOptions = gaps ? { [gaps]: true } : {};
  const heads = below(3), tails = Math.max(0, below(7) - 2), leftover = random() < 0.5, whole = random() < 0.85;
  const priced = (tokens) => Math.max(1, whole ? Math.round(tokens) : tokens);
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
    const still = compile > 0 && random() < 0.3;
    for (let k = still ? 0 : 1 + below(5); k > 0; k--) append();
    const open = list.filter((c) => !c.l1Id);
    while (open.length >= size + 6) {
      const twined = gaps && open.length >= 2 * size + 6 && random() < 0.5, ids = open.splice(0, twined ? 2 * size : size).map((c) => c.id);
      for (const part of twined ? [0, 1].map((odd) => ids.filter((_, i) => i % 2 === odd)) : [ids]) made.produceL1(part);
    }
    if (random() < 0.4) mergeUp();
    const event = random(), at = below(list.length), some = list[at];
    if (event < 0.08) { base.set(some.id, 20 + below(300)); events.push('edit'); }
    else if (event < 0.16 && list.length > 12) {
      const siblings = some.l1Id ? list.filter((c) => c.l1Id === some.l1Id).length : 2;
      if (siblings > 1 && at >= heads && at < list.length - Math.max(3, tails + 1)) { list.splice(at, 1); events.push('removal'); }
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
    list.forEach((c, i) => { c.sequence = i; c.rawTokens = priced(base.get(c.id) * factor); c.currentResolution = presentation?.leaves.get(c.id)?.level ?? 0; });
    const head = list.slice(0, heads), tail = list.slice(list.length - tails), sum = (chunks) => chunks.reduce((tokens, c) => tokens + c.rawTokens, 0);
    const inputs = {
      chunks: list.map((c) => ({ ...c })), summaries: new Map(made.summaries),
      recallPairTokens: new Map([...made.summaries.keys()].map((id) => [id, priced((recall.get(id) ?? 40) * factor)])),
      headTokens: sum(head), tailTokens: sum(tail) + (leftover ? 5 + below(60) : 0),
      headChunkIds: new Set(head.map((c) => c.id)), tailChunkIds: new Set(tail.map((c) => c.id)),
    };
    const kinds = [gaps === 'preserveGapBearingSummaries' && 'summaries with gaps', gaps === 'treeifyNonContiguousSummaries' && 'summaries with gaps taken apart',
      list.some((c) => c.pinned && c.l1Id) && 'a message fixed raw inside a summary', leftover && 'tail tokens without a message', !whole && 'fractional token counts',
      still && 'no new message', [...head, ...tail].some((c) => presentation?.leaves.get(c.id)?.repHash === 'an older text') && 'a text in the head or tail written anew', [...presentation?.leaves.values() ?? []].some((e) => e.repHash === 'an older text') && 'a text written anew under its id'].filter(Boolean);
    const frontier = yield {
      inputs, events, kinds, maxTokens: random() < 0.1 ? wall * 0.8 : random() < 0.1 ? wall * 1.5 : wall,
      options: {
        policy, adoptEpsilon, ...grid,
        ...forestOptions, hysteresisCertificate: true,
        latentDemand: { mergeThreshold: 3, fallbackRecallTokens: 40, maxCandidates: 8, mode: 'joint' },
        ...(presentation ? { presentation } : {}), ...(cache ? { cache } : {}), currentImmutablePrefixHash: random() < 0.1 ? 'changed' : 'prefix',
      },
    };
    if (!frontier || random() < 0.1) continue;
    const before = presentation, currentSeq = (before?.currentSeq ?? 0) + 1;
    presentation = { currentSeq, leaves: new Map(new CanonicalSummaryForest(inputs, forestOptions).orderedLeaves().map((leaf) => {
      const level = frontier.get(leaf.id) ?? 0, repHash = leaf.repHashes[leaf.availableLevels.indexOf(level)], entry = before?.leaves.get(leaf.id);
      return [leaf.id, entry && entry.level === level && entry.repHash === repHash ? entry : { level, repHash, lastChangedSeq: currentSeq }];
    })) };
    // A text written anew under the same id: every cut loses continuity there, and no unit of the layout is another one.
    if (random() < 0.3) {
      // One in three times in the head or the tail, where no cut can answer for it.
      const ends = heads + tails, end = ends > 0 && random() < 1 / 3 ? below(ends) : -1;
      const { repHash } = presentation.leaves.get(list[end < 0 ? below(list.length) : end < heads ? end : list.length - 1 - (end - heads)].id);
      for (const [id, entry] of presentation.leaves) if (entry.repHash === repHash) presentation.leaves.set(id, { ...entry, repHash: 'an older text' });
    }
    const layout = renderLayout(inputs, new SummaryTree(inputs), frontier), units = layout.units.length;
    cache = { immutablePrefixHash: 'prefix', layout, markers: [Math.ceil(units / 2), units].map((unitIndex) => ({ unitIndex, offset: layout.units[unitIndex]?.offset ?? layout.totalTokens })) };
  }
}



// Every estimate from the sums the search carried, beside the walk through the same cut: a wrong one shows even where that cut wouldn't win.
const estimates = { checked: 0, fromSums: 0, wrong: 0 };
const { TerminalPolicyEvaluator } = await load(process.env.MINE ?? 'src', 'adaptive/kv-unified-terminal');
const { estimate } = TerminalPolicyEvaluator.prototype;
TerminalPolicyEvaluator.prototype.estimate = function (trace, tokens, carried) {
  const told = estimate.call(this, trace, tokens, carried);
  if (!carried) return told;
  const walked = estimate.call(this, trace, tokens), apart = (a, b) => a.lower > b.upper || b.lower > a.upper;
  estimates.checked++; if (carried.continuity > 0 && this.cachedAfter?.()) estimates.fromSums++;
  if (told.cacheChurn !== walked.cacheChurn || told.budgetPenalty !== walked.budgetPenalty || told.matchesPresentation !== walked.matchesPresentation ||
    apart(told.fidelity, walked.fidelity) || apart(told.continuity, walked.continuity)) {
    if (estimates.wrong++ < 3) console.log(`WRONG ESTIMATE: churn ${told.cacheChurn}, walked ${walked.cacheChurn}`);
  }
  return told;
};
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
  if (r?.feasible) Object.assign(facts, {
    layout: r.selected.layout.units.map((u) => `${u.kind} ${u.key} ${u.offset}`).join('|'),
    candidates: r.candidates.map((c, i) => [c.renderedTokens, c.cacheChurn, c.continuityLoss, c.fidelityLoss, c.budgetPenalty, c.score, i < 40 ? step.inputs.chunks.map((m) => c.frontier.get(m.id) ?? 0).join('') : ''].join('/')).join(' '),
    floors: `${r.cacheFloor} ${r.continuityFloor}`, certificate: JSON.stringify(r.certificate ?? null), counters: JSON.stringify(r.propagation ?? null), enumeration: JSON.stringify(r.enumeration),
  });
  const carried = r?.feasible && step.options.presentation ? r.candidates.find((c) => c.continuityLoss === 0 && c.cacheChurn === 0) : undefined;
  const gain = carried ? (carried.score - Math.min(...r.candidates.map((c) => c.score))) / step.options.adoptEpsilon : null;
  return { gain, solution, facts, pool: r?.feasible ? r.candidates.length : 0, labels: r?.propagation?.labelsCreated ?? 0, error };
};
const before = (step) => step.inputs.chunks.map((c) => step.options.presentation.leaves.get(c.id)?.level ?? 0).join('');
const count = { histories: 0, compiles: 0, 'searched by both': 0, 'close calls made on purpose': 0, 'of them the plan changes': 0, 'of them the plan stays': 0, 'close calls (gain from 2/3 to 4/3 of the tolerance)': 0, 'of them just below': 0, 'of them just above': 0, 'ended with an error in both': 0, 'most candidates': 0, 'labels made': 0 }, differs = {}, errors = {};
const kinds = {};
let shown = 0;
const end = performance.now() + Number(minutes) * 60_000;
for (let seed = Number(first); performance.now() < end; seed++) {
  count.histories++;
  const a = {}, b = {}, run = history(seed, seed % 12 === 7 ? 8 : Number(compiles));
  for (let next = run.next(), n = 0; !next.done && performance.now() < end; n++) {
    const step = next.value, proof = n % 4 === 0;
    const x = solve('main', main, step, a, proof), y = solve('mine', mine, step, b, proof);
    count.compiles++;
    if (x.labels) {
      count['searched by both']++;
      for (const kind of [...step.kinds, step.kinds.length > 2 ? 'three or more of these at once' : 'at most two of these']) kinds[kind] = (kinds[kind] ?? 0) + 1;
    }
    if (JSON.parse(x.facts.certificate ?? 'null')) count['decided by the proof'] = (count['decided by the proof'] ?? 0) + 1;
    if (x.labels && x.gain >= 2 / 3 && x.gain <= 4 / 3) { count['close calls (gain from 2/3 to 4/3 of the tolerance)']++; count[x.gain <= 1 ? 'of them just below' : 'of them just above']++; }
    if (x.error && y.error) { count['ended with an error in both']++; errors[x.error.slice(0, 60)] = (errors[x.error.slice(0, 60)] ?? 0) + 1; }
    count['most candidates'] = Math.max(count['most candidates'], x.pool);
    count['labels made'] += x.labels;
    for (const p of new Set([...Object.keys(x.facts), ...Object.keys(y.facts)])) if (x.facts[p] !== y.facts[p]) {
      differs[p] = (differs[p] ?? 0) + 1;
      const [u, v] = [x, y].map(({ facts }) => String(facts[p])); let at = 0;
      while (at < u.length && u[at] === v[at]) at++;
      if (shown++ < 6) console.log(`DIFFERENT, history ${seed}, compile ${n}, ${p}, from character ${at}:\n  main ${u.slice(Math.max(0, at - 30), at + 160)}\n  mine ${v.slice(Math.max(0, at - 30), at + 160)}`);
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
if (estimates.wrong) differs['estimates against the walk'] = estimates.wrong;
console.log('ESTIMATES', JSON.stringify(estimates));
console.log('SEARCHES WITH', JSON.stringify(kinds));
console.log('DIFFERS FROM MAIN', JSON.stringify(differs), 'errors', JSON.stringify(errors));
console.log('TIME IN MS', JSON.stringify(took));
