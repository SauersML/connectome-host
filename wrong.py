"""wrong.py NAME: makes one mistake on purpose in the source."""
import sys
p = "src/strategies/autobiographical.ts"; t = open(p).read()
a, b = {
    "prices-through-the-shared-order": ("prices.at[prices.order.get(message.id) ?? -1]", "prices.at[this._storeOrder.get(message.id) ?? -1]"),
    "nothing-ever-crosses": ("if (!messages.some((m, i) => sentRaw(i) && l1s.has(m.id))) return new Set();", "if (l1s) return new Set();"),
    "nothing-counts-as-folded": ("folded[at] = 1;", "folded[at] = 0;"),
}[sys.argv[1]]
assert t.count(a) == 1, t.count(a)
open(p, "w").write(t.replace(a, b))
