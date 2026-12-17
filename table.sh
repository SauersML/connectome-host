set -uo pipefail
git clone -q https://github.com/anima-research/context-manager today || exit 1
cp -r today road
git -C today checkout -q 72f5d9ff
git -C road checkout -q 6fe34c3d2e126444f132f008fdaebb6a30ff3274
(cd road && git apply ../road.patch) || exit 1
for way in today road; do (cd $way && npm ci > npm.log 2>&1) || { grep error $way/npm.log | head -30; exit 1; }; done
mkdir -p stores out
one() {
  export WIDTH=$1 SEED=$2 SIZE=$3 GROW=$4 N=$5
  node -e "require('fs').rmSync('stores/made',{recursive:true,force:true})"
  node --max-old-space-size=13000 open-cost.mjs make today stores/made $SIZE | tail -1
  bun open-cost.mjs live today stores/made 4 | grep TOTAL
  for way in today road; do
    node -e "require('fs').rmSync('stores/copy',{recursive:true,force:true})"; cp -r stores/made stores/copy
    echo "==== $WIDTH:$SEED $SIZE growing by $GROW, $way"
    FACTS=1 /usr/bin/time -f 'MEMORY highest %M kB' -o out/mem.txt timeout 1500 bun open-cost.mjs open $way stores/copy $N > out/$way.txt || echo "RUN $way ended with $?"
    python3 facts.py out/$way.txt; cat out/mem.txt; grep TOTAL out/$way.txt
  done
  grep '^VIEW' out/today.txt > out/a; grep '^VIEW' out/road.txt > out/b
  cmp out/a out/b && echo "SAME VIEW in $(wc -l < out/a) requests"
}
if [ "$PART" = first ]; then one 6 0 200000 8000 13; one 6 2 280000 8000 13; one 6 0 200000 200 60
else one 6 0 350000 8000 13; one 6 0 500000 200 8; fi
