set -uo pipefail
red=0
bash trees.sh || exit 1
cd score && cp -r ../pos/src main-src && cp ../wide_judge.mjs ../seeds_judge.mjs .
node --test --test-reporter=spec dist/test/adaptive/*.test.js > all.log 2>&1 || red=1
sed -n '/failing tests/,$p' all.log | cut -c1-300 | head -60
grep '^ℹ \(tests\|pass\|fail\)' all.log
bun seeds_judge.mjs || red=1
for first in 1 1001 2001 3001; do timeout 760 bun wide_judge.mjs $first 11 > /tmp/judge$first.log 2>&1 || echo "ended early" >> /tmp/judge$first.log & done
wait
for first in 1 1001 2001 3001; do echo "==== score, histories from $first"; tail -30 /tmp/judge$first.log | cut -c1-1000; done
grep -h 'DIFFERS FROM MAIN' /tmp/judge*.log | grep -v 'DIFFERS FROM MAIN {}' && red=1
[ "$(grep -l 'DIFFERS FROM MAIN {}' /tmp/judge*.log | wc -l)" = 4 ] || red=1
# The first version compared the tail too early, and these histories didn't notice. Now they have to.
cp -r src bad-src && python3 - <<'E' || red=1
p = 'bad-src/adaptive/kv-unified-subtree.ts'; t = open(p).read(); a = 'finished = this.flush(finished, Number.POSITIVE_INFINITY);'
assert t.count(a) == 1
open(p, 'w').write(t.replace(a, ''))
E
MINE=bad-src timeout 400 bun wide_judge.mjs 1 4 > /tmp/bad.log 2>&1
echo "==== the version with the tail error"; grep "WRONG ESTIMATE" /tmp/bad.log; tail -5 /tmp/bad.log | cut -c1-1000
grep -q 'DIFFERS FROM MAIN {"' /tmp/bad.log || { echo "NOT NOTICED"; red=1; }
# A counter-check: one term of the sum in another order is a different last digit, and the wide comparison has to notice (the seeds are small, there it may round the same).
cp -r src good-src && python3 - <<'E' || red=1
p = 'src/adaptive/kv-unified-certificate.ts'; t = open(p).read(); a = 'magnitude += Math.abs(ownFidelity) + Math.abs(slope * ownTokens);'
assert t.count(a) == 2
open(p, 'w').write(t.replace(a, 'magnitude = magnitude + Math.abs(ownFidelity) + Math.abs(slope * ownTokens);'))
E
echo "==== wrong on purpose: the rounding allowance summed in another order"
bun seeds_judge.mjs | tail -1; timeout 200 bun wide_judge.mjs 1 2 | grep DIFFERS | tee /tmp/bad.log | cut -c1-200
grep -q 'DIFFERS FROM MAIN {"' /tmp/bad.log || { echo "NOT NOTICED"; red=1; }
[ $red = 0 ] && echo "ALL OF IT GREEN" || echo "SOMETHING ABOVE IS RED"
exit $red
