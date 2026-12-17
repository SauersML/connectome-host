set -uo pipefail
failed=0
for way in old diag; do
  base=bd96ae496b38ba4953c9ca8f9a044d2caafe6d93
  git clone -q https://github.com/anima-research/context-manager $way && git -C $way checkout -q $base || exit 1
  (cd $way && git apply ../$way.patch && npm ci > npm.log 2>&1) || { echo "BUILD $way failed"; grep error $way/npm.log | head -20; exit 1; }
  [ $way = old ] && continue
  (cd $way && node --test --test-reporter=spec dist/test/adaptive/*.test.js > all.log 2>&1) || failed=1
  echo "TESTS $way $(grep '^ℹ \(tests\|pass\|fail\)' $way/all.log | tr '\n' ' ')"
  sed -n '/failing tests/,$p' $way/all.log | cut -c1-300 | head -40
done
export STEPS=1 MINUTES=4 SHAPE=2 AGE=300 WARM=5 GAPS=6 GROW=4 SIZE=200000
for eps in 3000 1000000000; do
for way in old diag; do
  unset KVU_SUBTREE_DIAG; [ $way = diag ] && export KVU_SUBTREE_DIAG=1
  EPS=$eps bun shape.mjs $PWD/$way 8 2> /tmp/$way.txt > /tmp/$way.json || echo "ended with an error"
  node -e "const r = require('/tmp/$way.json'); console.log('SAME tolerance $eps $way', r.digest, r.plans)"
done
grep -E 'kvu-proof|kvu-subtree. roots|L6|top row' /tmp/diag.txt | tail -12 | cut -c1-300
echo "lines with anything but the diagnosis: $(grep -vE 'kvu-|^  L[0-9]|^  top row|^STEP|^$' /tmp/diag.txt | wc -l)"
done
exit $failed
