set -euo pipefail
export WIDTH=6 SEED=0
mkdir -p /tmp/s
node --max-old-space-size=10000 open-cost.mjs make main /tmp/s/one 200000 | tail -1
bun open-cost.mjs live main /tmp/s/one 3 | tail -1
for way in main cols; do
  cp -r /tmp/s/one /tmp/s/$way
  echo "==== long $way"
  GROW=200 FACTS=1 timeout 840 bun open-cost.mjs open $way /tmp/s/$way 200 > /tmp/$way.log || echo "STOPPED by the time limit"
  grep 'FACT\|TOTAL' /tmp/$way.log | cut -c1-520
done
