set -euo pipefail
git clone -q https://github.com/anima-research/context-manager main
cp -r main now
git -C main checkout -q bd96ae496b38ba4953c9ca8f9a044d2caafe6d93
git -C now checkout -q 6fe34c3d2e126444f132f008fdaebb6a30ff3274
cp -r main cols; cp -r now nowcols
(cd cols && git apply ../cols25.patch); (cd nowcols && git apply ../cols.patch)
for way in main cols now nowcols; do (cd $way && npm ci > npm.log 2>&1 || { grep error npm.log | head -30; exit 1; }); done
(cd cols && cp -r ../main/src main-src && cp ../cols_judge.mjs ../mutate_cols.mjs .)
for first in 1 1001 2001; do (cd cols && timeout 660 bun cols_judge.mjs $first 9 > /tmp/judge$first.log 2>&1 || echo "ended early" >> /tmp/judge$first.log) & done
wait
for first in 1 1001 2001; do echo "==== histories from $first"; tail -40 /tmp/judge$first.log | cut -c1-900; done
(cd cols && node --test --test-reporter=spec dist/test/adaptive/*.test.js > all.log 2>&1 || true; grep '^✖\|^ℹ\|rror\|labels alike\|most labels' all.log | head -40)
(cd cols && node mutate_cols.mjs 0.05) || echo "WRONG ON PURPOSE ended early"
export WIDTH=6 SEED=0
mkdir -p /tmp/s
node --max-old-space-size=10000 open-cost.mjs make main /tmp/s/one 350000 | tail -1
bun open-cost.mjs live main /tmp/s/one 3 | tail -1
for way in main cols; do
  cp -r /tmp/s/one /tmp/s/$way
  echo "==== 6:0:350000 $way"
  GROW=8000 FACTS=1 bun open-cost.mjs open $way /tmp/s/$way 13 > /tmp/$way.log
  grep 'FACT\|TOTAL\|STEP request' /tmp/$way.log | grep -v accepted | cut -c1-520
done
export SHAPE=2 AGE=300 WARM=5 STEPS=1 MINUTES=4 GAPS=6 GROW=4 KVU_SUBTREE_DIAG=1
for way in now nowcols; do
  echo "==== where the time goes at 270,000: $way"
  bun shape.mjs $PWD/$way 14 2>&1 > /tmp/$way.json | grep 'STEP\|kvu-subtree\|  L[0-9]' | tail -60 | cut -c1-330
done
