set -euo pipefail
git clone -q https://github.com/anima-research/context-manager main
git -C main checkout -q 6fe34c3d2e126444f132f008fdaebb6a30ff3274
cp -r main cols
(cd cols && git apply ../cols.patch)
for way in main cols; do (cd $way && npm ci > npm.log 2>&1 || { grep error npm.log | head -30; exit 1; }); done
export SHAPE=2 AGE=300 WARM=5 GAPS=6 GROW=4 STEPS=1 MINUTES=5
for way in main cols; do
  echo "==== bun $way"
  bun --cpu-prof --cpu-prof-dir=/tmp/bun-$way shape.mjs $PWD/$way 20 2>&1 > /tmp/$way.json | grep STEP | cut -c1-330 || echo "bun ended with an error"
  node prof.mjs /tmp/bun-$way/*.cpuprofile 50 || echo "no profile"
done
for way in main cols; do
  echo "==== node $way"
  node --max-old-space-size=10000 --cpu-prof --cpu-prof-dir=/tmp/node-$way shape.mjs $PWD/$way 20 2>&1 > /tmp/$way.json | grep STEP | tail -5 | cut -c1-330 || echo "node ended with an error"
  node prof.mjs /tmp/node-$way/*.cpuprofile 50 || echo "no profile"
done
