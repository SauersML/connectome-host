set -euo pipefail
git clone -q https://github.com/anima-research/context-manager main
git -C main checkout -q 6fe34c3d2e126444f132f008fdaebb6a30ff3274
cp -r main first; cp -r main cols
(cd first && git apply ../cols-first.patch && cp ../first-label-pool.test.ts test/adaptive/)
(cd cols && git apply ../cols.patch)
for way in main first cols; do (cd $way && npm ci > npm.log 2>&1 || { grep error npm.log | head -30; exit 1; }); done
echo "==== the red test as it was"
(cd first && node --test --test-reporter=spec dist/test/adaptive/first-label-pool.test.js 2>&1 | head -70) || true
echo "==== the test as it is now"
(cd cols && node --test --test-reporter=spec dist/test/adaptive/kv-unified-label-pool.test.js 2>&1 | head -30) || true
export WIDTH=6 SEED=0
mkdir -p /tmp/s
node --max-old-space-size=10000 open-cost.mjs make main /tmp/s/one 200000 | tail -1
bun open-cost.mjs live main /tmp/s/one 3 | tail -1
for way in main cols; do
  cp -r /tmp/s/one /tmp/s/$way
  echo "==== ordinary $way"
  GROW=200 FACTS=1 timeout 840 bun open-cost.mjs open $way /tmp/s/$way 150 > /tmp/$way.log || echo "STOPPED by the time limit"
  grep 'FACT\|TOTAL' /tmp/$way.log | cut -c1-520
done
