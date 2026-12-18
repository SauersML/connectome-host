set -uo pipefail
red=0
if [ "$PART" = count ]; then
  echo "==== after how many passes could a failing proof stop? counts only, no times"
  git clone -q https://github.com/anima-research/context-manager counted && cd counted && git checkout -q 6fe34c3d2e126444f132f008fdaebb6a30ff3274 && git apply ../count.patch || exit 1
  npm ci > npm.log 2>&1 || { grep error npm.log | head -30; exit 1; }
  OUT=$PWD/out bash ../count.sh | tee count.txt
  [ "$(grep -c '^TALLY' count.txt)" -ge 7 ] && ! grep 'ended with an error\|by mistake [1-9]' count.txt && echo "ALL OF IT GREEN" && exit 0
  echo "SOMETHING ABOVE IS RED"; exit 1
fi
git clone -q https://github.com/anima-research/context-manager today || exit 1
trees='rows both'
for way in $trees; do cp -r today $way; git -C $way checkout -q 6fe34c3d2e126444f132f008fdaebb6a30ff3274; (cd $way && git apply ../$way.patch) || exit 1; done
for way in $trees; do (cd $way && npm ci > npm.log 2>&1) || { grep error $way/npm.log | head -30; exit 1; }; done
if [ "$PART" = same ]; then
  cd both && cp -r ../rows/src main-src && cp ../wide_judge.mjs ../seeds_judge.mjs .
  node --test --test-reporter=spec dist/test/adaptive/*.test.js > all.log 2>&1 || red=1
  echo "TESTS" $(grep '^ℹ \(tests\|pass\|fail\)' all.log)
  sed -n '/failing tests/,$p' all.log | grep '^✖' | cut -c1-200 | head
  bun seeds_judge.mjs || red=1
  for first in 1 1001 2001 3001; do timeout 700 bun wide_judge.mjs $first 10 > judge$first.log 2>&1 || echo "ended early" >> judge$first.log & done; wait
  for first in 1 1001 2001 3001; do echo "==== histories from $first"; tail -12 judge$first.log | cut -c1-900; done
  [ "$(grep -l '^DIFFERS FROM MAIN {} ' judge*.log | wc -l)" = 4 ] || red=1
  wrong() { cp -r src $1; python3 ../wrong.py $1 || red=1; for first in 1 3001; do MINE=$1 timeout 260 bun wide_judge.mjs $first 3 > $1-$first.log 2>&1 & done; wait
    echo "==== wrong on purpose, $1"; cat $1-*.log | grep '^DIFFERS\|^ESTIMATES' | cut -c1-240; cat $1-*.log | grep -q 'DIFFERS FROM MAIN {"' || { echo "NOT NOTICED"; red=1; }; }
  wrong bad-tail; wrong bad-outside
  [ $red = 0 ] && echo "ALL OF IT GREEN" || echo "SOMETHING ABOVE IS RED"
  exit $red
fi
mkdir -p stores out
export WIDTH=6 SEED=0 FACTS=1
runs() {
  local size=$1 grow=$2 n=$3 warm=$4; shift 4
  GROW=$grow node --max-old-space-size=13000 open-cost.mjs make rows stores/made $size | tail -1
  GROW=$grow bun open-cost.mjs live rows stores/made $warm | grep TOTAL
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
  echo "==== 200,000 messages, short new ones, 60 requests: the row search, and with the two commits"
  runs 200000 200 60 4 rows both both rows rows both
else
  echo "==== whole requests at 350,000 messages: the row search, and with the two commits"
  runs 350000 8000 13 3 rows both both rows rows both
fi
[ $red = 0 ] && echo "ALL OF IT GREEN" || echo "SOMETHING ABOVE IS RED"
exit $red
