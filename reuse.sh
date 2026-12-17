set -uo pipefail
git clone -q https://github.com/anima-research/context-manager pos && git -C pos checkout -q 6fe34c3d2e126444f132f008fdaebb6a30ff3274 || exit 1
(cd pos && git apply ../pos.patch && npm ci > /tmp/npm.log 2>&1) || { grep error /tmp/npm.log | head -20; exit 1; }
node why.mjs pos && node reuse.mjs pos || exit 1
mkdir -p /tmp/s
export WIDTH=6 SEED=0
for size in 350000 200000; do
  node --max-old-space-size=10000 open-cost.mjs make pos /tmp/s/$size $size | tail -1
  bun open-cost.mjs live pos /tmp/s/$size 3 | tail -1
  echo "==== $size messages, one long message a request"
  REUSE=/tmp/reuse-$size.txt GROW=8000 FACTS=1 bun open-cost.mjs open pos /tmp/s/$size 13 > /tmp/open-$size.log
  grep FACT /tmp/open-$size.log | cut -c1-1100
  sed 's/^/REUSE /' /tmp/reuse-$size.txt
done
export STEPS=1 MINUTES=4
echo "==== 270000 messages, four short messages a request, merges waiting"
REUSE=/tmp/reuse-270.txt SHAPE=2 AGE=300 WARM=5 GAPS=6 GROW=4 SIZE=270000 EPS=3000 bun shape.mjs $PWD/pos 16 2>&1 > /tmp/out.json | grep STEP | cut -c1-240
sed 's/^/REUSE /' /tmp/reuse-270.txt
