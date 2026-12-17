set -euo pipefail
git clone -q https://github.com/anima-research/context-manager pos
git -C pos checkout -q 6fe34c3d2e126444f132f008fdaebb6a30ff3274
(cd pos && git apply ../pos.patch && npm ci > npm.log 2>&1) || { grep error pos/npm.log | head -30; exit 1; }
cd pos && cp ../mutate_pos.mjs .
node --test --test-reporter=spec dist/test/adaptive/*.test.js > all.log 2>&1 || true
sed -n '/failing tests/,$p' all.log | cut -c1-300 | head -60
grep '^ℹ \(tests\|pass\|fail\)' all.log
node mutate_pos.mjs || true
