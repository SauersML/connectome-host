set -uo pipefail
bash trees.sh || exit 1
export WIDTH=6 SEED=0
mkdir -p /tmp/s
node --max-old-space-size=10000 open-cost.mjs make pos /tmp/s/one 350000 | tail -1
bun open-cost.mjs live pos /tmp/s/one 3 | tail -1
cp -r pos why && node why.mjs why
for way in why pos terms; do
  cp -r /tmp/s/one /tmp/s/$way
  echo "==== 6:0:350000 $way"
  GROW=8000 FACTS=1 bun open-cost.mjs open $way /tmp/s/$way 13 > /tmp/$way.log
  grep 'FACT\|TOTAL\|STEP request' /tmp/$way.log | grep -v accepted | cut -c1-1100
done
for way in pos terms; do
  cp -r /tmp/s/one /tmp/s/prof-$way
  echo "==== the whole request at 350000, $way"
  GROW=8000 bun --cpu-prof --cpu-prof-dir=/tmp/whole-$way open-cost.mjs open $way /tmp/s/prof-$way 13 > /tmp/prof.log
  OUTSIDE=1 node parts.mjs /tmp/whole-$way/*.cpuprofile 13 25
done
