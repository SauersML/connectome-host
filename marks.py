"""What happened inside each short proof: python3 marks.py LOG, a log with mark.mjs's lines between Bun's clean-up lines (BUN_JSC_logGC=1)."""
import re, sys
inside, start, runs, pauses = False, "", 0, 0.0
request = 0
for line in open(sys.argv[1], errors="replace"):
    # A mark can land in the middle of a clean-up line, so look for it anywhere.
    m = re.search(r"MARK proof starts \| (.*)", line)
    if m:
        inside, start, runs, pauses, request = True, m[1].strip(), 0, 0.0, request + 1
        continue
    m = re.search(r"MARK proof ends after (\d+) ms, of it scoring setup (\d+) \| (.*)", line)
    if m:
        print(f"PROOF {request}: {m[1]:>5} ms, scoring setup {m[2]:>4} | clean-ups in it {runs}, pauses {pauses:.0f} ms | before: {start} | after: {m[3].strip()}")
        inside = False
        continue
    if inside:
        runs += len(re.findall(r"START M", line))
        pauses += sum(float(p) for p in re.findall(r"\bp=([\d.]+)ms", line))
