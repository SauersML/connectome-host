set -uo pipefail
failed=0
for tree in on542 newest old; do
  bash tree.sh $tree || { failed=1; continue; }
  cd $tree
  mv main-src cols_judge.mjs mutate_cols.mjs /tmp/ 2>/dev/null; mkdir -p /tmp/$tree; mv /tmp/main-src /tmp/$tree/
  npx tsc --noEmit && echo "TYPES $tree fine" || { echo "TYPES $tree wrong"; failed=1; }
  if [ -f scripts/test-each-file.sh ]; then timeout 800 bash scripts/test-each-file.sh > suite.log 2>&1; else timeout 800 npm test > suite.log 2>&1; fi
  code=$?
  echo "SUITE $tree ended with $code"
  [ $code = 0 ] || failed=1
  grep '^not ok\|✖\|^# \(tests\|pass\|fail\) \|^ℹ \(tests\|pass\|fail\) ' suite.log | sort | uniq -c | sort -rn | head -25
  tail -4 suite.log | cut -c1-200
  cd ..
done
exit $failed
