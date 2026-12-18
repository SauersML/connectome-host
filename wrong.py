"""wrong.py NAME: one mistake on purpose. bad-tail compares the tail before what is buffered; bad-outside forgets what the messages outside the middle lose."""
import sys
a, b = {"bad-tail": ("finished = this.flush(finished, Number.POSITIVE_INFINITY);", ""),
        "bad-outside": ("continuity: continuity + outside,", "continuity,")}[sys.argv[1]]
p = sys.argv[1] + "/adaptive/kv-unified-subtree.ts"; t = open(p).read()
assert t.count(a) == 1, t.count(a)
open(p, "w").write(t.replace(a, b))
