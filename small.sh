set -uo pipefail
failed=0
for way in pos terms old diag; do
  base=6fe34c3d2e126444f132f008fdaebb6a30ff3274
  case $way in old|diag) base=bd96ae496b38ba4953c9ca8f9a044d2caafe6d93;; esac
  git clone -q https://github.com/anima-research/context-manager $way && git -C $way checkout -q $base || exit 1
  (cd $way && git apply ../$way.patch && npm ci > npm.log 2>&1) || { echo "BUILD $way failed"; grep error $way/npm.log | head -20; exit 1; }
  [ $way = old ] && continue
  (cd $way && node --test --test-reporter=spec dist/test/adaptive/*.test.js > all.log 2>&1) || failed=1
  echo "TESTS $way $(grep '^ℹ \(tests\|pass\|fail\)' $way/all.log | tr '\n' ' ')"
  sed -n '/failing tests/,$p' $way/all.log | cut -c1-300 | head -40
done
export STEPS=1 MINUTES=4 SHAPE=2 AGE=300 WARM=5 GAPS=6 GROW=4 SIZE=200000 EPS=3000
for way in old diag; do
  [ $way = diag ] && export KVU_SUBTREE_DIAG=1
  bun shape.mjs $PWD/$way 8 2> /tmp/$way.txt > /tmp/$way.json || echo "ended with an error"
  node -e "const r = require('/tmp/$way.json'); console.log('SAME $way', r.digest, r.plans)"
done
grep -A12 'kvu-subtree. roots' /tmp/diag.txt | tail -26 | cut -c1-900
exit $failed
