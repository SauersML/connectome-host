set -euo pipefail
(cd cols && cp -r ../main/src main-src && cp ../cols_judge.mjs ../mutate_cols.mjs . && node mutate_cols.mjs 0.4) || echo "WRONG ON PURPOSE ended early"
for first in 1 1001 2001; do (cd cols && bun cols_judge.mjs $first 8 > /tmp/judge$first.log 2>&1 || echo "ended early" >> /tmp/judge$first.log) & done
wait
for first in 1 1001 2001; do echo "==== histories from $first"; tail -40 /tmp/judge$first.log | cut -c1-900; done
echo "==== the red test as it was, on the first form"
cp -r plain first
(cd first && git apply ../cols-first.patch && cp ../first-label-pool.test.ts test/adaptive/ && npm ci > npm.log 2>&1; node --test --test-reporter=spec dist/test/adaptive/first-label-pool.test.js 2>&1 | head -60) || true
(cd cols && node --test --test-reporter=spec dist/test/adaptive/*.test.js > all.log 2>&1 || true; grep '^✖\|^ℹ\|rror\|labels alike\|most labels' all.log | head -40)
node --max-old-space-size=10000 open-cost.mjs make main /tmp/where 350000 | tail -1
bun open-cost.mjs live main /tmp/where 3 | tail -1
echo "==== where the faster search's time goes"
GROW=8000 JSC=1 KVU_SUBTREE_DIAG=1 DIAG=1 bun open-cost.mjs open cols /tmp/where 5 | grep -v accepted | cut -c1-1200 | tail -150
export WIDTH=6 SEED=0
mkdir -p /tmp/s
node --max-old-space-size=10000 open-cost.mjs make main /tmp/s/one 200000 | tail -1
bun open-cost.mjs live main /tmp/s/one 3 | tail -1
for way in main cols price both; do
  cp -r /tmp/s/one /tmp/s/$way
  echo "==== long $way"
  GROW=200 FACTS=1 timeout 300 bun open-cost.mjs open $way /tmp/s/$way 100 > /tmp/$way.log || echo "STOPPED by the time limit"
  grep 'FACT\|TOTAL' /tmp/$way.log | cut -c1-520
done
