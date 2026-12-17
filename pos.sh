set -euo pipefail
bun rows_bench.mjs; bun rows_bench.mjs
git clone -q https://github.com/anima-research/context-manager main
git -C main checkout -q 6fe34c3d2e126444f132f008fdaebb6a30ff3274
cp -r main cols
(cd cols && git apply ../cols.patch)
cp -r cols pos
(cd pos && git apply ../pos.patch)
for way in main cols pos; do (cd $way && npm ci > npm.log 2>&1 || { grep error npm.log | head -30; exit 1; }); done
(cd pos && cp -r ../cols/src main-src && cp ../pos_judge.mjs ../mutate_pos.mjs .)
(cd pos && node --test --test-reporter=spec dist/test/adaptive/*.test.js > all.log 2>&1 || true; grep '^✖\|^ℹ\|rror:' all.log | head -30)
(cd pos && node mutate_pos.mjs) || echo "WRONG ON PURPOSE ended early"
for first in 1 1001 2001 3001; do (cd pos && timeout 700 bun pos_judge.mjs $first 9 > /tmp/judge$first.log 2>&1 || echo "ended early" >> /tmp/judge$first.log) & done
wait
for first in 1 1001 2001 3001; do echo "==== histories from $first"; tail -30 /tmp/judge$first.log | cut -c1-1000; done
export SHAPE=2 AGE=300 WARM=5 GAPS=6 GROW=4 STEPS=1 MINUTES=4
for way in main cols pos cols pos; do
  echo "==== 270,000 $way"
  bun shape.mjs $PWD/$way 24 2>&1 > /tmp/$way.json | grep STEP | sed 's/.*connectome-host.//' | cut -c1-240
  node -e "const r = require('/tmp/$way.json'); console.log('SAME', r.digest, r.plans)"
done
unset SHAPE AGE WARM GAPS STEPS MINUTES
export WIDTH=6 SEED=0
mkdir -p /tmp/s
node --max-old-space-size=10000 open-cost.mjs make main /tmp/s/one 350000 | tail -1
bun open-cost.mjs live main /tmp/s/one 3 | tail -1
for way in cols pos; do
  cp -r /tmp/s/one /tmp/s/$way
  echo "==== 6:0:350000 $way"
  GROW=8000 FACTS=1 bun open-cost.mjs open $way /tmp/s/$way 13 > /tmp/$way.log
  grep 'FACT\|TOTAL\|STEP request' /tmp/$way.log | grep -v accepted | cut -c1-520
done
