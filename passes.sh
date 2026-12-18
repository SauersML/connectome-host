set -uo pipefail
red=0
git clone -q https://github.com/anima-research/context-manager cm && cd cm && git checkout -q 72f5d9ff66aae1577adda15aeb821b7ae22458b5 && git apply --index ../passes.patch || exit 1
[ "$(git write-tree)" = 238fd446ac09c22dc179fd629ba4b7a48f6c6905 ] && echo "SAME TREE as commit bea6caafdab1a831ed9a4c9b2d33391861da8ee2" || { echo "ANOTHER TREE"; exit 1; }
npm ci > ../npm.log 2>&1 || { grep error ../npm.log | head -30; exit 1; }
npx tsc --noEmit && echo "TYPES fine" || red=1
npm run build > ../build.log 2>&1 && echo "BUILD fine" || { tail -20 ../build.log; red=1; }
bash scripts/test-each-file.sh > ../suite.log 2>&1; code=$?
echo "SUITE ended with $code"; [ $code = 0 ] || red=1
echo "TESTS $(grep -E '^(# |ℹ )(tests|pass|fail|skipped) ' ../suite.log | awk '{n[$2] += $3} END {for (k in n) printf "%s %d  ", k, n[k]}') in $(ls dist/test/*.test.js dist/test/adaptive/*.test.js | wc -l) files"
grep '^not ok\|✖' ../suite.log | sort | uniq -c | sort -rn | head -20 | cut -c1-240
tail -5 ../suite.log | cut -c1-200
wrong() {
  local name=$1; shift
  python3 ../wrong.py $name && npx tsc || { echo "WRONG $name couldn't be built"; red=1; return; }
  if node --test "$@" > ../wrong.log 2>&1; then echo "WRONG $name: NOT NOTICED"; noticed=0; else echo "WRONG $name: noticed by $(grep -c '^not ok\|^ *✖' ../wrong.log) lines"; noticed=1; fi
  git checkout -q -- src
}
wrong prices-through-the-shared-order dist/test/sent-prices.test.js; [ $noticed = 1 ] || red=1
wrong nothing-ever-crosses dist/test/window-edge-summaries.test.js; [ $noticed = 1 ] || red=1
wrong nothing-counts-as-folded dist/test/kv-unified*.test.js dist/test/adaptive/*.test.js
[ $red = 0 ] && echo "ALL OF IT GREEN" || echo "SOMETHING ABOVE IS RED"
exit $red
