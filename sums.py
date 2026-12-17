"""Per run: whole requests and planning, the first two requests left out."""
import json, statistics as st, sys
for name in sys.argv[1:]:
    rows = [json.loads(line[5:]) for line in open(f"out/{name}.txt") if line.startswith("FACT ")]
    late = rows[2:]
    plan = [sum(v for k, v in r["plan"].items() if k in ("forestMs", "baseSolveMs", "demandMs")) for r in late]
    whole = [r["ms"] for r in late]
    print(f"RUN {name} | requests {len(late)} | whole: together {sum(whole) / 1000:.1f} s, median {st.median(whole):.0f} ms | planning: together {sum(plan) / 1000:.1f} s, median {st.median(plan):.0f} ms")
    print("  each request, ms", [round(v) for v in whole])
