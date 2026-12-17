set -uo pipefail
git clone -q https://github.com/anima-research/context-manager rows || exit 1
git -C rows checkout -q 6fe34c3d2e126444f132f008fdaebb6a30ff3274
cp -r rows both
for way in rows both; do (cd $way && git apply ../$way.patch) || exit 1; done
for way in rows both; do (cd $way && npm ci > npm.log 2>&1) || { grep error $way/npm.log | head -30; exit 1; }; done
export WIDTH=6 SEED=0
mkdir -p stores out
node --max-old-space-size=13000 open-cost.mjs make rows stores/made 350000 | tail -1
bun open-cost.mjs live rows stores/made 3 | grep TOTAL
n=0
for way in rows both both rows rows both; do
  n=$((n + 1))
  node -e "require('fs').rmSync('stores/copy',{recursive:true,force:true})"; cp -r stores/made stores/copy
  GROW=8000 FACTS=1 /usr/bin/time -f 'MEMORY highest %M kB' -o out/mem.txt bun open-cost.mjs open $way stores/copy 13 > out/$n-$way.txt || echo "RUN $way ended with $?"
  python3 sums.py $n-$way; cat out/mem.txt; grep TOTAL out/$n-$way.txt
done
