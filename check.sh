set -uo pipefail
bash trees.sh || exit 1
cd terms && cp -r ../pos/src main-src && cp ../cols_judge.mjs ../mutate_terms.mjs .
node --test --test-reporter=spec dist/test/adaptive/*.test.js > all.log 2>&1
sed -n '/failing tests/,$p' all.log | cut -c1-300 | head -60
grep '^ℹ \(tests\|pass\|fail\)' all.log
node mutate_terms.mjs
for first in 1 1001 2001 3001; do timeout 760 bun cols_judge.mjs $first 11 > /tmp/judge$first.log 2>&1 || echo "ended early" >> /tmp/judge$first.log & done
wait
for first in 1 1001 2001 3001; do echo "==== terms, histories from $first"; tail -30 /tmp/judge$first.log | cut -c1-1000; done
