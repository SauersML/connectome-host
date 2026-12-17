set -uo pipefail
red=0
bash trees.sh || exit 1
cd score && cp -r ../pos/src main-src && cp ../wide_judge.mjs ../mutate_score.mjs .
node --test --test-reporter=spec dist/test/adaptive/*.test.js > all.log 2>&1 || red=1
sed -n '/failing tests/,$p' all.log | cut -c1-300 | head -60
grep '^ℹ \(tests\|pass\|fail\)' all.log
node mutate_score.mjs || red=1
for first in 1 1001 2001 3001; do timeout 760 bun wide_judge.mjs $first 11 > /tmp/judge$first.log 2>&1 || echo "ended early" >> /tmp/judge$first.log & done
wait
for first in 1 1001 2001 3001; do echo "==== score, histories from $first"; tail -30 /tmp/judge$first.log | cut -c1-1000; done
grep -h 'DIFFERS FROM MAIN' /tmp/judge*.log | grep -v 'DIFFERS FROM MAIN {}' && red=1
[ "$(grep -l 'DIFFERS FROM MAIN {}' /tmp/judge*.log | wc -l)" = 4 ] || red=1
# Why two candidate lists of 81a2f72 were different: its tail tokens as one sum as soon as emptying the buffer broke the prefix.
cp -r src before-src && python3 - <<'E' || red=1
p = 'before-src/adaptive/kv-unified-subtree.ts'; t = open(p).read(); a = 'let finished = label;'; b = 'finished = this.flush(finished, Number.POSITIVE_INFINITY);'
assert t.count(a) == 1 and t.count(b) == 1
open(p, 'w').write(t.replace(b, '').replace(a, 'let finished = this.flush(label, Number.POSITIVE_INFINITY);'))
E
for first in 1045 2046; do echo "==== 81a2f72 again, history $first"; MINE=before-src timeout 200 bun wide_judge.mjs $first 1 | grep -A2 'DIFFERENT,' | cut -c1-260; done
# The first version compared the tail too early, and these histories didn't notice. Now they have to.
cp -r src bad-src && python3 - <<'E' || red=1
p = 'bad-src/adaptive/kv-unified-subtree.ts'; t = open(p).read(); a = 'finished = this.flush(finished, Number.POSITIVE_INFINITY);'
assert t.count(a) == 1
open(p, 'w').write(t.replace(a, ''))
E
MINE=bad-src timeout 400 bun wide_judge.mjs 1 4 > /tmp/bad.log 2>&1
echo "==== the version with the tail error"; grep "WRONG ESTIMATE" /tmp/bad.log; tail -5 /tmp/bad.log | cut -c1-1000
grep -q 'DIFFERS FROM MAIN {"' /tmp/bad.log || { echo "NOT NOTICED"; red=1; }
[ $red = 0 ] && echo "ALL OF IT GREEN" || echo "SOMETHING ABOVE IS RED"
exit $red
