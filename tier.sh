set -uo pipefail
for way in pos loop; do
  git clone -q https://github.com/anima-research/context-manager $way && git -C $way checkout -q 6fe34c3d2e126444f132f008fdaebb6a30ff3274 || exit 1
  (cd $way && git apply ../$way.patch && npm ci > npm.log 2>&1) || { grep error $way/npm.log | head -20; exit 1; }
  cp -r $way mark-$way && node mark.mjs mark-$way || exit 1
done
export WIDTH=6 SEED=0 GROW=8000
mkdir -p /tmp/s
GROW=200 node --max-old-space-size=10000 open-cost.mjs make pos /tmp/s/one 350000 | tail -1
GROW=200 bun open-cost.mjs live pos /tmp/s/one 3 | tail -1
n=0
for way in pos loop loop pos pos loop loop pos; do
  n=$((n + 1))
  cp -r /tmp/s/one /tmp/s/mark-$n
  echo "==== $way, run $n"
  bun open-cost.mjs open mark-$way /tmp/s/mark-$n 8 > /tmp/marks-$n.log 2>&1
  grep -E "MARK|STEP request [0-9]+ \||TOTAL" /tmp/marks-$n.log | cut -c1-150
  python3 -c "import shutil; shutil.rmtree('/tmp/s/mark-$n')"
done
