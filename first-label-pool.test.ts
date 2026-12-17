import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LabelPool, bucketRepresentatives, compose, coverApproximationPool, type Delta, type Label } from '../../src/adaptive/kv-unified-subtree.js';

function randomFrom(seed: number): () => number {
  let state = (seed * 2654435761) >>> 0 || 1;
  return () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

// The columns are only a faster way to write the pruning down: the labels
// that stay, their order and their envelopes are the ones that come out when
// every label is an object and goes into its grid cell one by one.
test('AS IT WAS: a composition pruned in columns leaves the labels that pruning one by one leaves', () => {
  let taken = 0, left = 0, ties = 0;
  for (let seed = 1; seed <= 400; seed++) {
    const random = randomFrom(seed), upTo = (n: number) => Math.floor(random() * n);
    // Few different values make ties; fractions make sums that depend on their order.
    const value = seed % 2 ? () => 10 * upTo(12) : () => random() * 120;
    const envelope = () => ({ token: value(), continuity: value(), fidelity: value(), cache: value() });
    const cacheRelevant = seed % 3 > 0, maxTokens = 60 + upTo(200), cell = 5 + upTo(60);
    const incoming: Label[] = Array.from({ length: 1 + upTo(30) }, (_, i) => ({
      tokens: value(), extension: value(), continuity: value(), fidelity: value(), pending: [], approximation: envelope(),
      cache: { intact: false, matchedUnits: 0, cachedTokens: upTo(2), cachedUnits: upTo(2) }, trace: { parent: null, ids: [`in${upTo(8)}`], level: i % 2 },
    }));
    const deltas: Delta[] = Array.from({ length: 1 + upTo(30) }, () => ({
      tokens: value(), extension: value(), continuity: value(), fidelity: value(), exitIntact: false, units: 0, marker: null, approximation: envelope(),
      trace: { parent: null, ids: [`under${upTo(8)}`], level: 1 },
    }));
    const cacheKey = (label: Label) => `${label.cache.cachedUnits}:${label.cache.cachedTokens}`;
    const signature = (label: Label) => JSON.stringify(label.trace);
    const order = (a: Label, b: Label) => {
      const byNumbers = a.fidelity - b.fidelity || a.continuity - b.continuity || a.tokens - b.tokens || (cacheRelevant ? b.extension - a.extension : 0);
      if (!byNumbers && a !== b) ties++;
      return byNumbers || signature(a).localeCompare(signature(b));
    };

    const all = [...incoming.filter((_, i) => i % 5 === 0), ...incoming.flatMap((label) => deltas.map((delta) => compose(label, delta)))];
    const groups = new Map<string, Label[]>();
    for (const label of all) {
      if (label.tokens > maxTokens) continue;
      const key = [cacheRelevant ? cacheKey(label) : '', Math.ceil(label.tokens / cell), Math.floor(label.continuity / cell), Math.floor(label.fidelity / (2 * cell))].join('/');
      groups.set(key, [...(groups.get(key) ?? []), label]);
    }
    const expected = [...groups.values()].flatMap((group) => group.length === 1 ? group
      : coverApproximationPool(group, bucketRepresentatives(group, cacheRelevant, order), cacheRelevant));

    const pool = new LabelPool(maxTokens);
    for (let i = 0; i < incoming.length; i += 5) pool.add(incoming[i]);
    for (const label of incoming) pool.addAll(label, deltas);
    assert.equal(pool.pushed, all.length);
    assert.deepEqual(pool.representatives(cell, cell, 2 * cell, cacheRelevant, cacheKey, signature), expected, `pool ${seed}`);
    taken += all.length; left += expected.length;
  }
  assert.ok(left < taken / 3, `most labels go: ${left} of ${taken} left`);
  assert.ok(ties > 100, `labels alike in every number: ${ties}`);
});
