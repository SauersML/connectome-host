"""One line per run from the FACT lines, and the plan's view of the history where it changed. Usage: facts.py FILE..."""
import json, statistics as st, sys
for f in sys.argv[1:]:
    rows, views = [], {}
    for line in open(f):
        if line.startswith("FACT "): rows.append(json.loads(line[5:]))
        if line.startswith("VIEW "): v = json.loads(line[5:]); views[v["request"]] = v["oldestFirst"]
    later = rows[1:]
    if not later: print("FACTS none"); continue
    plan = [sum(v for k, v in r["plan"].items() if k in ("forestMs", "baseSolveMs", "demandMs")) for r in later]
    share = [r["anew"] / r["letters"] for r in later]
    anew = [s * r["tokens"] for s, r in zip(share, later)]
    cost = [2 * a + 0.1 * (r["tokens"] - a) for a, r in zip(anew, later)]
    changed = [(r["request"].split()[-1], r["moved"], round(a / 1000)) for r, a in zip(later, anew) if r["moved"]]
    print(f"FACTS requests {len(later)} | plan ms median {st.median(plan):.0f} most {max(plan):.0f} | request ms median {st.median(r['ms'] for r in later):.0f} | proved {sum(bool(r['proved']) for r in later)}"
          f" | changed {len(changed)} | sent anew {sum(anew) / 1e6:.2f} million tokens | mean size {st.mean(r['tokens'] for r in later):.0f} | mean loss {st.mean(r['loss'] for r in later):.0f} | mean score {st.mean(r['score'] for r in later):.0f} | input cost per request {st.mean(cost) / 1000:.1f} thousand")
    print("PLAN ms, each request", [round(v) for v in plan], "| request ms", [round(r["ms"]) for r in later])
    print("CHANGED (request, messages moved, thousand tokens anew)", changed[:20])
    print("SENT ANEW without a change, median thousand tokens", round(st.median([a for a, r in zip(anew, later) if not r["moved"]] or [0]) / 1000, 1))
    for name in [rows[0]["request"], rows[-1]["request"]]: print("VIEW", name, "oldest tenth first:", json.dumps(views.get(name)))
