set -uo pipefail
for way in cols pos; do
  git clone -q https://github.com/anima-research/context-manager $way && git -C $way checkout -q 6fe34c3d2e126444f132f008fdaebb6a30ff3274 || exit 1
  (cd $way && git apply ../$way.patch && npm ci > npm.log 2>&1) || { grep error $way/npm.log | head -20; exit 1; }
done
export WIDTH=6 SEED=0
mkdir -p /tmp/s
node --max-old-space-size=10000 open-cost.mjs make pos /tmp/s/one 350000 | tail -1
bun open-cost.mjs live pos /tmp/s/one 3 | tail -1
n=0
for way in cols pos cols pos; do
  n=$((n + 1))
  cp -r /tmp/s/one /tmp/s/$way$n
  echo "==== 6:0:350000 $way$n"
  GROW=8000 FACTS=1 bun open-cost.mjs open $way /tmp/s/$way$n 9 > /tmp/$way$n.log
  grep 'FACT\|TOTAL' /tmp/$way$n.log | grep -v accepted | cut -c1-900
done
for way in cols pos; do
  cp -r /tmp/s/one /tmp/s/prof-$way
  echo "==== the whole request at 350000, $way"
  GROW=8000 bun --cpu-prof --cpu-prof-dir=/tmp/whole-$way open-cost.mjs open $way /tmp/s/prof-$way 9 > /tmp/prof.log
  OUTSIDE=1 node parts.mjs /tmp/whole-$way/*.cpuprofile 9 40
done
