set -euo pipefail
git clone -q https://github.com/anima-research/context-manager pos
git -C pos checkout -q 6fe34c3d2e126444f132f008fdaebb6a30ff3274
(cd pos && git apply ../pos.patch && npm ci > npm.log 2>&1) || { grep error pos/npm.log | head -30; exit 1; }
export SHAPE=2 AGE=300 WARM=5 GAPS=6 GROW=4 STEPS=1 MINUTES=5
for size in 200000 270000 350000; do
  for eps in 3000 1000000000; do
    echo "==== $size messages, tolerance $eps"
    where=/tmp/prof-$size-$eps
    SIZE=$size EPS=$eps /usr/bin/time -f 'MEMORY highest %M kB' -o /tmp/mem.txt bun --cpu-prof --cpu-prof-dir=$where shape.mjs $PWD/pos 16 2> /tmp/steps.txt > /tmp/out.json || echo "ended with an error"
    grep STEP /tmp/steps.txt | cut -c1-200
    cat /tmp/mem.txt
    node parts.mjs $where/*.cpuprofile "$(grep -c STEP /tmp/steps.txt)" 30 || echo "no profile"
  done
done
