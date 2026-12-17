set -uo pipefail
red=0
git clone -q https://github.com/anima-research/context-manager today || exit 1
[ "$PART" = calm ] && trees='both loop' || trees='rows both loop'
for way in $trees; do cp -r today $way; git -C $way checkout -q 6fe34c3d2e126444f132f008fdaebb6a30ff3274; (cd $way && git apply ../$way.patch) || exit 1; done
git -C today checkout -q 72f5d9ff
for way in today $trees; do (cd $way && npm ci > npm.log 2>&1) || { grep error $way/npm.log | head -30; exit 1; }; done
mkdir -p stores out
export WIDTH=6 SEED=0 FACTS=1
runs() {
  local size=$1 grow=$2 n=$3 warm=$4; shift 4
  GROW=$grow node --max-old-space-size=13000 open-cost.mjs make today stores/made $size | tail -1
  GROW=$grow bun open-cost.mjs live today stores/made $warm | grep TOTAL
  local k=0 all=
  for way in "$@"; do
    k=$((k + 1))
    node -e "require('fs').rmSync('stores/copy',{recursive:true,force:true})"; cp -r stores/made stores/copy
    GROW=$grow /usr/bin/time -f 'MEMORY highest %M kB' -o out/mem.txt bun open-cost.mjs open $way stores/copy $n > out/$k-$way.txt || { echo "RUN $k-$way ended with an error"; red=1; }
    python3 read.py one $k-$way || red=1
    cat out/mem.txt; all="$all $k-$way"
  done
  python3 read.py same $all || red=1
}
if [ "$PART" = calm ]; then
  echo "==== 200,000 messages, short new ones, 60 requests: today and all steps"
  runs 200000 200 60 4 today loop loop today today loop
  echo "==== planning at 270,000 messages, the proof holds: without and with the loop"
  for way in both loop loop both; do
    SHAPE=2 AGE=300 WARM=5 GAPS=6 GROW=4 SIZE=270000 EPS=1000000000 STEPS=1 MINUTES=4 bun shape.mjs $PWD/$way 16 2> out/steps.txt > out/shape.json || { echo "ended with an error"; red=1; }
    node -e "const r = require('./out/shape.json'), v = r.rows.slice(3).map((x) => x.pick).sort((a, b) => a - b); console.log('PLANNING', '$way', 'plans', v.length, 'median', Math.round(v[v.length >> 1]), 'most', Math.round(v.at(-1)), 'digest', r.digest)" | tee -a out/shape.txt
  done
  [ "$(sed 's/.*digest //' out/shape.txt | sort -u | wc -l)" = 1 ] && echo "SAME plans" || { echo "DIFFERENT plans"; red=1; }
else
  echo "==== whole requests at 350,000 messages: rows, both commits, both and the loop"
  runs 350000 8000 13 3 rows both loop loop both rows both rows loop
fi
[ $red = 0 ] && echo "ALL OF IT GREEN" || echo "SOMETHING ABOVE IS RED"
exit $red
