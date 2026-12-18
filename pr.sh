set -uo pipefail
red=0
git clone -q https://github.com/anima-research/context-manager today || exit 1
trees='rows both'
for way in $trees; do cp -r today $way; git -C $way checkout -q 6fe34c3d2e126444f132f008fdaebb6a30ff3274; (cd $way && git apply ../$way.patch) || exit 1; done
for way in $trees; do (cd $way && npm ci > npm.log 2>&1) || { grep error $way/npm.log | head -30; exit 1; }; done
  cd both && cp -r ../rows/src main-src && cp ../wide_judge.mjs ../seeds_judge.mjs .
  node --test --test-reporter=spec dist/test/adaptive/*.test.js > all.log 2>&1 || red=1
  echo "TESTS" $(grep '^ℹ \(tests\|pass\|fail\)' all.log)
  sed -n '/failing tests/,$p' all.log | grep '^✖' | cut -c1-200 | head
  bun seeds_judge.mjs || red=1
  for first in 1 1001 2001 3001; do timeout 340 bun wide_judge.mjs $first 4 > judge$first.log 2>&1 || echo "ended early" >> judge$first.log & done; wait
  for first in 1 1001 2001 3001; do echo "==== histories from $first"; tail -12 judge$first.log | cut -c1-900; done
  [ "$(grep -l '^DIFFERS FROM MAIN {} ' judge*.log | wc -l)" = 4 ] || red=1
  wrong() { cp -r src $1; python3 ../wrong.py $1 || red=1; for first in 1 3001; do MINE=$1 timeout 180 bun wide_judge.mjs $first 2 > $1-$first.log 2>&1 & done; wait
    echo "==== wrong on purpose, $1"; cat $1-*.log | grep '^DIFFERS\|^ESTIMATES' | cut -c1-240; cat $1-*.log | grep -o 'a text in the head or tail written anew":[0-9]*'; cat $1-*.log | grep -q 'DIFFERS FROM MAIN {"' || { echo "NOT NOTICED"; red=1; }; }
  wrong bad-tail; wrong bad-outside
  [ $red = 0 ] && echo "ALL OF IT GREEN" || echo "SOMETHING ABOVE IS RED"
  exit $red
