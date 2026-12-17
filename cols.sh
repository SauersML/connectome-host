set -euo pipefail
mkdir -p /tmp/s
for h in 6:0:350000 6:2:280000 6:0:200000; do
  IFS=: read WIDTH SEED SIZE <<< $h
  export WIDTH SEED
  rm -rf /tmp/s/*
  node --max-old-space-size=10000 open-cost.mjs make main /tmp/s/one $SIZE | tail -1
  bun open-cost.mjs live main /tmp/s/one 3 | tail -1
  for way in main cols; do
    cp -r /tmp/s/one /tmp/s/$way
    echo "==== $h $way"
    GROW=8000 FACTS=1 SCORES=1 KVU_SUBTREE_DIAG=1 DIAG=1 bun open-cost.mjs open $way /tmp/s/$way 13 > /tmp/$way.log
    grep 'FACT\|  best of\|TOTAL\|kvu-subtree. roots' /tmp/$way.log | grep -v accepted | cut -c1-700
  done
done
