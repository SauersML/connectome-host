set -uo pipefail
git clone -q https://github.com/anima-research/context-manager newest
cp -r newest old
git -C newest checkout -q 6fe34c3d2e126444f132f008fdaebb6a30ff3274
git -C old checkout -q bd96ae496b38ba4953c9ca8f9a044d2caafe6d93
(cd newest && git apply ../cols.patch) || exit 1
(cd old && git apply ../cols25.patch) || exit 1
failed=0
for tree in newest old; do
  echo "==== $tree"
  cd $tree
  npm ci > npm.log 2>&1 || { grep error npm.log | head -30; exit 1; }
  npx tsc --noEmit && echo "TYPES fine" || { echo "TYPES wrong"; failed=1; }
  npm run build > build.log 2>&1 && echo "BUILD fine" || { tail -20 build.log; failed=1; }
  if [ -f scripts/test-each-file.sh ]; then timeout 1100 bash scripts/test-each-file.sh > suite.log 2>&1; else timeout 1100 npm test > suite.log 2>&1; fi
  code=$?
  echo "SUITE ended with $code"
  [ $code = 0 ] || failed=1
  grep -c '^ok\|^✔\|^    ✔\|^  ✔' suite.log | sed 's/^/GREEN lines /'
  grep '^not ok\|✖\|^# \(tests\|pass\|fail\)\|^ℹ \(tests\|pass\|fail\) ' suite.log | sort | uniq -c | sort -rn | head -30
  tail -6 suite.log | cut -c1-200
  cd ..
done
exit $failed
