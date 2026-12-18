set -uo pipefail
red=0
git clone -q https://github.com/anima-research/context-manager cm && cd cm && git checkout -q 72f5d9ff66aae1577adda15aeb821b7ae22458b5 && git apply --index ../passes.patch || exit 1
[ "$(git write-tree)" = 7517ea5c364b99e70326f970fcdcf9d191bbb449 ] && echo "SAME TREE as commit 4a68e09c6143a629f1d97ee336cf6d6fd4d18a36" || { echo "ANOTHER TREE"; exit 1; }
npm ci > ../npm.log 2>&1 || { grep error ../npm.log | head -30; exit 1; }
npx tsc --noEmit && echo "TYPES fine" || red=1
npm run build > ../build.log 2>&1 && echo "BUILD fine" || { tail -20 ../build.log; red=1; }
echo "==== the new test as it was first written: where does it stop?"
cp test/sent-prices.test.ts ../kept.ts && cp ../first-sent-prices.ts test/sent-prices.test.ts && npx tsc
node dist/test/sent-prices.test.js 2>&1 | grep -v '^#' | head -30 | cut -c1-200
cp ../kept.ts test/sent-prices.test.ts && npx tsc && git diff --quiet || red=1
echo "==== every test file"
bash scripts/test-each-file.sh > ../suite.log 2>&1; code=$?
echo "SUITE ended with $code"; [ $code = 0 ] || red=1
echo "TESTS $(grep -E '^(# |ℹ )(tests|pass|fail|skipped) ' ../suite.log | awk '{n[$2] += $3} END {for (k in n) printf "%s %d  ", k, n[k]}') in $(ls dist/test/*.test.js dist/test/adaptive/*.test.js | wc -l) files"
grep '^not ok\|✖' ../suite.log | sort | uniq -c | sort -rn | head -20 | cut -c1-240
tail -5 ../suite.log | cut -c1-200
[ $code = 0 ] || grep -A25 '^not ok' ../suite.log | head -60 | cut -c1-200
wrong() {
  local name=$1; shift
  python3 ../wrong.py $name && npx tsc || { echo "WRONG $name couldn't be built"; red=1; return; }
  if node --test "$@" > ../wrong.log 2>&1; then echo "WRONG $name: NOT NOTICED"; noticed=0; else echo "WRONG $name: noticed by $(grep -c '^not ok\|^ *✖' ../wrong.log) lines"; noticed=1; grep -h 'error: \|expected: \|actual: \|premise' ../wrong.log | head -4 | cut -c1-200; fi
  git checkout -q -- src
}
wrong prices-through-the-shared-order dist/test/sent-prices.test.js; [ $noticed = 1 ] || red=1
wrong nothing-ever-crosses dist/test/window-edge-summaries.test.js; [ $noticed = 1 ] || red=1
wrong nothing-counts-as-folded dist/test/kv-unified*.test.js dist/test/adaptive/*.test.js
[ $red = 0 ] && echo "ALL OF IT GREEN" || echo "SOMETHING ABOVE IS RED"
exit $red
