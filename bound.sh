set -euo pipefail
git clone -q https://github.com/anima-research/context-manager main
git -C main checkout -q 6fe34c3d2e126444f132f008fdaebb6a30ff3274
cp -r main price; cp -r main case
(cd price && git apply ../price.patch); (cd case && git apply ../case.patch)
for way in main price case; do (cd $way && npm ci > npm.log 2>&1 || { grep error npm.log | head -30; exit 1; }); done
for h in 6:0:200000 6:2:280000 6:0:350000; do
  IFS=: read WIDTH SEED SIZE <<< $h
  export WIDTH SEED
  mkdir -p /tmp/$h
  node --max-old-space-size=10000 open-cost.mjs make main /tmp/$h/one $SIZE | tail -1
  bun open-cost.mjs live main /tmp/$h/one 3 | tail -1
  for way in case price; do
    cp -r /tmp/$h/one /tmp/$h/$way
    echo "==== $h $way"
    PRICED_ALL=1 JUDGE=1 GROW=8000 FACTS=1 DIAG=1 bun open-cost.mjs open $way /tmp/$h/$way 13 > /tmp/$way.log
    grep 'FACT\|CASE\|PRICED\|TOTAL' /tmp/$way.log | cut -c1-900
  done
  node -e "require('fs').rmSync('/tmp/$h', { recursive: true, force: true })"
done
