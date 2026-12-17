set -euo pipefail
remove() { node -e "for (const p of process.argv.slice(1)) require('fs').rmSync(p, { recursive: true, force: true })" "$@"; }
mkdir -p /tmp/s
for h in 6:0:350000 6:2:280000 6:0:200000; do
  IFS=: read WIDTH SEED SIZE <<< $h
  export WIDTH SEED
  remove /tmp/s/one /tmp/s/main /tmp/s/cols
  node --max-old-space-size=10000 open-cost.mjs make main /tmp/s/one $SIZE | tail -1
  bun open-cost.mjs live main /tmp/s/one 3 | tail -1
  for way in main cols price both; do
    cp -r /tmp/s/one /tmp/s/$way
    echo "==== $h $way"
    GROW=8000 FACTS=1 bun open-cost.mjs open $way /tmp/s/$way 13 > /tmp/$way.log
    grep 'FACT\|TOTAL\|STEP request' /tmp/$way.log | grep -v accepted | cut -c1-520
    remove /tmp/s/$way
  done
done
