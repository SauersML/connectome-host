"""Clocks inside the scoring setup and the search setup, for measuring only. timers.py TREE"""
import pathlib, sys
tree = pathlib.Path(sys.argv[1])
def edit(name, pairs):
    p = tree / "src/adaptive" / name; t = p.read_text()
    for a, b in pairs:
        assert t.count(a) == 1, (name, t.count(a), a[:90])
        t = t.replace(a, b)
    p.write_text(t)
MARK = lambda name: f"(globalThis as any).clock?.('{name}');\n"
edit("kv-unified-terminal.ts", [
("    this.policy = normalizePolicy(options.policy);\n    this.maxTokens = options.maxTokens;\n    // A forest built", "    " + MARK("start") + "    this.policy = normalizePolicy(options.policy);\n    this.maxTokens = options.maxTokens;\n    // A forest built"),
("    const summaries = forest.allSummaries();\n    this.stride", "    " + MARK("S ids of the messages") + "    const summaries = forest.allSummaries();\n    this.stride"),
("    // The slots that depend only on leaf and receipt objects come from the\n", "    " + MARK("S summaries and tail") + "    // The slots that depend only on leaf and receipt objects come from the\n"),
("    const known = structure?.leaves ?? [];\n", "    " + MARK("S copying the kept slots") + "    const known = structure?.leaves ?? [];\n"),
("    const newest = this.chunks.at(-1)?.sequence ?? 0;\n", "    " + MARK("S units of the accepted layout") + "    const newest = this.chunks.at(-1)?.sequence ?? 0;\n"),
("    let age = 0;\n    for (let i = n - 1; i >= 0; i--) {\n      const chunk = this.chunks[i];\n", """    if ((globalThis as any).clock) {
      // The loop below, one concern at a time, on the same objects; the loop itself is timed as a whole after them.
      let x = 0;
      for (let i = n - 1; i >= 0; i--) { const c = this.chunks[i]; x += c.rawTokens + (c.salience ?? 1) + c.sequence; }
      (globalThis as any).clock('L reading the messages');
      for (let i = n - 1; i >= 0; i--) if (presentation?.leaves.get(this.chunks[i].id)) x++;
      (globalThis as any).clock('L accepted entry by name');
      for (let i = n - 1; i >= 0; i--) x += fidelityLeafBase(this.chunks[i], newest, this.policy);
      (globalThis as any).clock('L fidelity');
      let old = 0;
      for (let i = n - 1; i >= 0; i--) { const c = this.chunks[i], p = knownPrevious[i]; if (p) x += continuityLeafBase(c, p, currentSeq, old, this.policy); old += c.rawTokens; }
      (globalThis as any).clock('L continuity');
      for (let i = n - 1; i >= 0; i--) if (known[i] === leaves[i]) x++;
      (globalThis as any).clock('L comparing with the kept messages');
      (globalThis as any).sink = x;
    }
    let age = 0;
    for (let i = n - 1; i >= 0; i--) {
      const chunk = this.chunks[i];
"""),
("    if (fromForest) {\n      structures.set(forest.ownership, {", "    " + MARK("S the loop over the messages") + "    if (fromForest) {\n      structures.set(forest.ownership, {"),
])
edit("kv-unified-subtree.ts", [
("    this.policy = normalizePolicy(options.policy);\n    this.leaves = forest.orderedLeaves();\n", "    " + MARK("start") + "    this.policy = normalizePolicy(options.policy);\n    this.leaves = forest.orderedLeaves();\n"),
("    // Two lanes of a position-mixed hash", "    " + MARK("H ids and accepted levels") + "    // Two lanes of a position-mixed hash"),
("    if (this.diag && process.env.KVU_SUBTREE_DIAG_LEAF) {", "    " + MARK("H the check over every message") + "    if (this.diag && process.env.KVU_SUBTREE_DIAG_LEAF) {"),
("    const p = this.policy;\n    this.solveKey = [", "    " + MARK("H the rest") + "    const p = this.policy;\n    this.solveKey = ["),
])
p = tree / "src/adaptive/kv-unified.ts"; t = p.read_text()
def one(a, b):
    global t
    assert t.count(a) == 1, (t.count(a), a[:90])
    t = t.replace(a, b)
one("    const po = previous.sourceOptions;\n", "    " + MARK("start") + "    const po = previous.sourceOptions;\n")
one("    const chunks = orderedChunks(inputs.chunks);\n    const oldLeaves = previous.orderedLeafList;\n    if (chunks.length < oldLeaves.length) return null;\n",
    "    " + MARK("T comparing the summaries") + "    const chunks = orderedChunks(inputs.chunks);\n    " + MARK("T order of the messages") + "    const oldLeaves = previous.orderedLeafList;\n    if (chunks.length < oldLeaves.length) return null;\n")
one("    let lastSequence = oldLeaves.length > 0 ? oldLeaves[oldLeaves.length - 1].sequence : -Infinity;\n", "    " + MARK("T id and owner of every message") + "    let lastSequence = oldLeaves.length > 0 ? oldLeaves[oldLeaves.length - 1].sequence : -Infinity;\n")
one("    // The derived forest shares the full build's immutable base index and\n", "    " + MARK("T head and tail by name") + "    // The derived forest shares the full build's immutable base index and\n")
one("    if (!ownedLeafChanged) derived.internalHolesMemo", "    " + MARK("T comparing every message, building the new ones (only grown)") + "    if (!ownedLeafChanged) derived.internalHolesMemo")
one("    const chainOf: (readonly SummaryId[])[] = new Array(n);\n    const rebuilt", "    " + MARK("T head and tail by name, again (merge arrived)") + "    const chainOf: (readonly SummaryId[])[] = new Array(n);\n    const rebuilt")
one("    if (changedSummaryIds.size === 0) return null;\n", "    " + MARK("T owner of every message, again (merge arrived)") + "    if (changedSummaryIds.size === 0) return null;\n")
one("    const appendedIndex = new Map(previous.appendedIndex);\n    const previousConflicts = new Map(previous.constraintConflicts.map((conflict) => [conflict.leafId, conflict]));\n    const conflicts: ConstraintConflict[] = [];\n    const orderedLeaves: CanonicalLeaf[] = new Array(n);\n",
    "    " + MARK("T the changed summaries (merge arrived)") + "    const appendedIndex = new Map(previous.appendedIndex);\n    const previousConflicts = new Map(previous.constraintConflicts.map((conflict) => [conflict.leafId, conflict]));\n    const conflicts: ConstraintConflict[] = [];\n    const orderedLeaves: CanonicalLeaf[] = new Array(n);\n")
one("    roots.sort((a, b) => a.firstSequence - b.firstSequence || a.id.localeCompare(b.id));\n    return new CanonicalSummaryForest(inputs, options, {\n      ownership: {},", "    " + MARK("T messages and roots put together (merge arrived)") + "    roots.sort((a, b) => a.firstSequence - b.firstSequence || a.id.localeCompare(b.id));\n    return new CanonicalSummaryForest(inputs, options, {\n      ownership: {},")
p.write_text(t)
print("clocks in")
