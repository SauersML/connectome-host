// Makes the search in a copy of the tree say what it reused, what it worked out again and which input had changed. For measuring only.
// node reuse.mjs TREE, then run with REUSE=file: one JSON line per search.
import { readFileSync, writeFileSync } from 'node:fs';
const file = `${process.argv[2]}/src/adaptive/kv-unified-subtree.ts`;
let text = readFileSync(file, 'utf8');
const once = (a, b) => { if (text.split(a).length !== 2) throw new Error(`${text.split(a).length - 1} places: ${a}`); text = text.replace(a, () => b); };
once("import type { ChunkId } from './folding-strategy.js';\n", `import { appendFileSync } from 'node:fs';
import type { ChunkId } from './folding-strategy.js';
type Seen = { fidelity: Float64Array; continuity: Float64Array; tokens: Float64Array; level: Int32Array; matches: Uint8Array; external: Uint8Array };
let seenLast: Seen | null = null;
`);
once('  private diagPairs = 0;\n', `  private diagPairs = 0;
  private was: Seen | null = null;
  private now!: Seen;
  /** Time in sets worked out, without the sets worked out inside them. */
  private innerMs = 0;
  private readonly again = { sets: new Map<number, { solved: number; reused: number; ms: number }>(), why: new Map<string, number>(), asked: new Set<string>(),
    roots: 0, rootsAgain: 0, firstRootAgain: -1, rootLabels: 0, rootPushed: 0, rootMs: 0 };
  private level(level: number) { let l = this.again.sets.get(level); if (!l) this.again.sets.set(level, l = { solved: 0, reused: 0, ms: 0 }); return l; }
  private whyAgain(old: MemoEntry | undefined, summary: CanonicalSummary, structureA: number, structureB: number, from: number, to: number): void {
    const reasons: string[] = [];
    if (!old) reasons.push('no kept set');
    else {
      if (old.structureA !== structureA || old.structureB !== structureB) reasons.push('another structure');
      if (old.solveKey !== this.solveKey) reasons.push('a shared input: policy, grid or budget');
      if (this.was) {
        const a = this.was, b = this.now, n = Math.min(to, a.fidelity.length);
        const differs = (x: ArrayLike<number>, y: ArrayLike<number>) => { for (let i = from; i < n; i++) if (x[i] !== y[i]) return true; return false; };
        if (n < to) reasons.push('new messages');
        if (differs(a.tokens, b.tokens)) reasons.push('tokens');
        if (differs(a.fidelity, b.fidelity)) reasons.push('age in messages');
        if (differs(a.continuity, b.continuity)) reasons.push('age in tokens or since the last change');
        if (differs(a.level, b.level) || differs(a.matches, b.matches)) reasons.push('accepted level');
        if (differs(a.external, b.external)) reasons.push('counted elsewhere');
      }
    }
    const key = reasons.join(' + ') || 'none of these';
    this.again.why.set(key, (this.again.why.get(key) ?? 0) + 1);
    this.again.asked.add(summary.id);
  }
`);
once('    if (this.diag && previousSolveArrays) {\n', `    this.now = { fidelity: this.fidelityBase, continuity: this.continuityBase, tokens: Float64Array.from(this.leaves, (leaf) => leaf.rawTokens),
      level: this.previousLevel, matches: this.previousMatches, external: this.external };
    this.was = seenLast;
    seenLast = this.now;
    if (this.diag && previousSolveArrays) {
`);
once(`    let entry = this.memo ? this.memo.get(summary.id) : unheld.get(summary);
`, `    let entry = this.memo ? this.memo.get(summary.id) : unheld.get(summary);
    const old = entry;
`);
once(`        entry.solveKey !== this.solveKey || entry.hashA !== hashA || entry.hashB !== hashB) {
`, `        entry.solveKey !== this.solveKey || entry.hashA !== hashA || entry.hashB !== hashB) {
      this.whyAgain(old, summary, structureA, structureB, from, to);
`);
// Both kinds of sets: count, and time without the sets worked out inside.
text = text.split('this.summariesReused++;').join('this.summariesReused++; this.level(summary.level).reused++;');
const timed = (line, name) => once(line, `    const t = performance.now(), inside = this.innerMs; this.innerMs = 0;
${line}    const whole = performance.now() - t, l = this.level(summary.level);
    l.solved++; l.ms += whole - this.innerMs; this.innerMs = inside + whole;
`);
timed('    entry.broken = this.processSummary(zero, summary, undefined, Number.POSITIVE_INFINITY).map((label) => toDelta(label, false));\n');
once(`    this.summariesSolved++;
    entry.intactBy = this.token;
`, `    this.summariesSolved++;
    if (entry.intact) this.again.why.set("the last request's units moved", (this.again.why.get("the last request's units moved") ?? 0) + 1);
    entry.intactBy = this.token;
`);
timed('    const deltas = this.processSummary(zero, summary, undefined, Number.POSITIVE_INFINITY).map((label) => toDelta(label, true, units));\n');
once(`        labels = this.combine(labels, forest.summary(root.id)!, undefined, roots[r + 1]?.firstSequence ?? Number.POSITIVE_INFINITY);
`, `        const t = performance.now(), before = labels.length;
        this.innerMs = 0;
        labels = this.combine(labels, forest.summary(root.id)!, undefined, roots[r + 1]?.firstSequence ?? Number.POSITIVE_INFINITY);
        const o = this.again;
        o.rootMs += performance.now() - t - this.innerMs;
        o.roots++;
        o.rootLabels += labels.length;
        o.rootPushed += before * (this.memo?.get(root.id)?.broken?.length ?? 0);
        if (o.asked.has(root.id)) { o.rootsAgain++; if (o.firstRootAgain < 0) o.firstRootAgain = o.roots - 1; }
`);
once('    this.lastStats = this.stats;\n', `    this.lastStats = this.stats;
    if (process.env.REUSE) {
      const o = this.again, a = this.was, b = this.now, n = a ? Math.min(a.fidelity.length, b.fidelity.length) : 0;
      const count = (x: ArrayLike<number> | undefined, y: ArrayLike<number>) => { let c = 0, places = 0, last = -2; for (let i = 0; i < n; i++) if (x![i] !== y[i]) { c++; if (i > last + 1) places++; last = i; } return { messages: c, places }; };
      appendFileSync(process.env.REUSE, JSON.stringify({ messages: b.fidelity.length, more: a ? b.fidelity.length - a.fidelity.length : null, searchMs: Math.round(performance.now() - this.started),
        solved: this.summariesSolved, reused: this.summariesReused, levels: Object.fromEntries([...o.sets].sort((x, y) => x[0] - y[0]).map(([k, v]) => [k, { ...v, ms: Math.round(v.ms) }])),
        why: Object.fromEntries([...o.why].sort((x, y) => y[1] - x[1])), roots: o.roots, rootsAgain: o.rootsAgain, firstRootAgain: o.firstRootAgain,
        labelsPerRoot: Math.round(o.rootLabels / Math.max(1, o.roots)), rootPairs: o.rootPushed, rootMs: Math.round(o.rootMs),
        changed: a ? { ageInMessages: count(a.fidelity, b.fidelity), ageInTokens: count(a.continuity, b.continuity), acceptedLevel: count(a.level, b.level), tokens: count(a.tokens, b.tokens) } : null }) + '\\n');
    }
`);
writeFileSync(file, text);
