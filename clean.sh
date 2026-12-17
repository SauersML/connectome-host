set -uo pipefail
for way in cols pos; do
  git clone -q https://github.com/anima-research/context-manager $way && git -C $way checkout -q 6fe34c3d2e126444f132f008fdaebb6a30ff3274 || exit 1
  (cd $way && git apply ../$way.patch && npm ci > npm.log 2>&1) || { grep error $way/npm.log | head -20; exit 1; }
  cp -r $way mark-$way && node mark.mjs mark-$way || exit 1
done
export WIDTH=6 SEED=0 GROW=8000
mkdir -p /tmp/s
GROW=200 node --max-old-space-size=10000 open-cost.mjs make pos /tmp/s/one 350000 | tail -1
GROW=200 bun open-cost.mjs live pos /tmp/s/one 3 | tail -1
for way in cols pos; do
  cp -r /tmp/s/one /tmp/s/mark-$way
  echo "==== clean-ups, $way"
  BUN_JSC_logGC=1 bun open-cost.mjs open mark-$way /tmp/s/mark-$way 8 2>&1 | grep -E "MARK|GC<|STEP request" | cut -c1-260
done
for way in cols pos; do
  cp -r /tmp/s/one /tmp/s/prof-$way
  echo "==== functions, $way"
  bun --cpu-prof --cpu-prof-dir=/tmp/prof-$way open-cost.mjs open $way /tmp/s/prof-$way 8 > /tmp/prof.log
  DETAIL='short proof' node parts.mjs /tmp/prof-$way/*.cpuprofile 8 1
done
