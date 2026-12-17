set -euo pipefail
mkdir -p /tmp/s
node --max-old-space-size=10000 open-cost.mjs make main /tmp/s/one 280000
bun open-cost.mjs live main /tmp/s/one 3 | tail -1
for way in main cols; do
  cp -r /tmp/s/one /tmp/s/$way
  echo "==== $way 8,000 tokens more each turn"
  GROW=8000 SCORES=1 KVU_SUBTREE_DIAG=1 DIAG=1 bun open-cost.mjs open $way /tmp/s/$way 13 > /tmp/$way.log
  grep 'STEP\|  plan\|chosen\|best of\|TOTAL\|kvu-subtree. roots' /tmp/$way.log | grep -v accepted | cut -c1-500
done
