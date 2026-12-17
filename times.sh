set -uo pipefail
bash trees.sh || exit 1
export STEPS=1 MINUTES=4
for size in 200000 270000 350000; do
  for eps in 3000 1000000000; do
    for way in pos terms; do
      echo "==== $size messages, tolerance $eps, $way"
      SHAPE=2 AGE=300 WARM=5 GAPS=6 GROW=4 SIZE=$size EPS=$eps /usr/bin/time -f 'MEMORY highest %M kB' -o /tmp/mem.txt bun shape.mjs $PWD/$way 16 2> /tmp/steps.txt > /tmp/out.json || echo "ended with an error"
      grep STEP /tmp/steps.txt | sed 's/.*connectome-host.//' | cut -c1-200
      cat /tmp/mem.txt
      node -e "const r = require('/tmp/out.json'); console.log('SAME', r.digest, r.plans)"
    done
  done
done
for eps in 3000 1000000000; do
  echo "==== parts at 270000 messages, tolerance $eps, terms"
  SHAPE=2 AGE=300 WARM=5 GAPS=6 GROW=4 SIZE=270000 EPS=$eps bun --cpu-prof --cpu-prof-dir=/tmp/prof-$eps shape.mjs $PWD/terms 16 2> /tmp/steps.txt > /tmp/out.json || echo "ended with an error"
  node parts.mjs /tmp/prof-$eps/*.cpuprofile "$(grep -c STEP /tmp/steps.txt)" 12
done
