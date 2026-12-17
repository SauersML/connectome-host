set -uo pipefail
git clone -q https://github.com/anima-research/context-manager pos && git -C pos checkout -q 6fe34c3d2e126444f132f008fdaebb6a30ff3274 || exit 1
(cd pos && git apply ../pos.patch) || exit 1
cp -r pos terms
(cd terms && git apply ../terms.patch) || exit 1
failed=0
for way in pos terms; do
  cd $way
  npm ci > /tmp/npm-$way.log 2>&1 || { grep error /tmp/npm-$way.log | head -20; failed=1; cd ..; continue; }
  npx tsc --noEmit && echo "TYPES $way fine" || { echo "TYPES $way wrong"; failed=1; }
  if [ -f scripts/test-each-file.sh ]; then timeout 1100 bash scripts/test-each-file.sh > /tmp/suite-$way.log 2>&1; else timeout 1100 npm test > /tmp/suite-$way.log 2>&1; fi
  code=$?
  echo "SUITE $way ended with $code"
  [ $code = 0 ] || failed=1
  echo "TESTS $way $(grep -E '^(# |ℹ )(tests|pass|fail) ' /tmp/suite-$way.log | awk '{n[$2] += $3} END {for (k in n) printf "%s %d  ", k, n[k]}')"
  grep '^not ok\|✖' /tmp/suite-$way.log | sort | uniq -c | sort -rn | head -20 | cut -c1-240
  tail -4 /tmp/suite-$way.log | cut -c1-200
  cd ..
done
exit $failed
