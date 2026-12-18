"""read.py one RUN: its times. read.py same RUN...: is everything but the times the same? The first request is left out of the times."""
import json, re, statistics as st, sys
def load(name):
    facts, views, sent = [], {}, None
    for line in open(f"out/{name}.txt"):
        if line.startswith("FACT "): facts.append(json.loads(line[5:]))
        if line.startswith("VIEW "): v = json.loads(line[5:]); views[v["request"]] = v["oldestFirst"]
        if line.startswith("TOTAL "): sent = re.search(r"sent (\w+)", line)[1]
    return facts, views, sent
kind, *names = sys.argv[1:]
if kind == "one":
    facts = load(names[0])[0][1:]
    for what, rows in (("all", facts), ("proof held", [r for r in facts if r["proved"]]), ("searched", [r for r in facts if not r["proved"]])):
        if not rows: continue
        plan = [sum(v for k, v in r["plan"].items() if k in ("forestMs", "baseSolveMs", "demandMs")) for r in rows]
        whole = [r["ms"] for r in rows]
        print(f"RUN {names[0]:8} | {what:10} {len(rows):3} requests | whole: median {st.median(whole):6.0f}, mean {st.mean(whole):6.0f}, together {sum(whole) / 1000:6.1f} s | planning: median {st.median(plan):6.0f}, mean {st.mean(plan):6.0f}, most {max(plan):6.0f}")
    print("  each request, ms", [round(r["ms"]) for r in facts])
else:
    first, *others = [load(n) for n in names]
    keep = ("request", "proved", "moved", "tokens", "letters", "anew", "loss", "budget", "score")
    plain = lambda facts: [[r[k] for k in keep] for r in facts]
    wrong = [n for n, x in zip(names[1:], others) if x[2] != first[2] or plain(x[0]) != plain(first[0]) or not x[0]
             or any(x[1][r] != first[1][r] for r in x[1].keys() & first[1].keys())]
    common = min(len(x[1].keys() & first[1].keys()) for x in others)
    print("DIFFERENT" if wrong else "SAME", wrong or f"in {len(names)} runs: sent {first[2]}, {len(first[0])} requests, the view of the history in at least {common}")
    sys.exit(bool(wrong) or first[2] is None)
