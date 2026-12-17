set -uo pipefail
git clone -q https://github.com/anima-research/context-manager terms && git -C terms checkout -q 6fe34c3d2e126444f132f008fdaebb6a30ff3274 || exit 1
(cd terms && git apply ../terms.patch && npm ci > npm.log 2>&1) || { grep error terms/npm.log | head -20; exit 1; }
cp -r terms count && node score.mjs count || exit 1
export WIDTH=6 SEED=0
mkdir -p /tmp/s
node --max-old-space-size=10000 open-cost.mjs make terms /tmp/s/one 350000 | tail -1
bun open-cost.mjs live terms /tmp/s/one 3 | tail -1
cp -r /tmp/s/one /tmp/s/two
echo "==== counts at 350000"
SCORE=/tmp/score350.txt GROW=8000 bun open-cost.mjs open count /tmp/s/one 9 > /tmp/open.log
sed 's/^/COUNT /' /tmp/score350.txt
echo "==== functions at 350000"
GROW=8000 bun --cpu-prof --cpu-prof-dir=/tmp/prof350 open-cost.mjs open terms /tmp/s/two 9 > /tmp/open2.log
DETAIL='final scoring,combining,smallest plan and comparison' node parts.mjs /tmp/prof350/*.cpuprofile 9 1
export STEPS=1 MINUTES=4 SHAPE=2 AGE=300 WARM=5 GAPS=6 GROW=4 SIZE=270000 EPS=3000
echo "==== counts at 270000"
SCORE=/tmp/score270.txt bun shape.mjs $PWD/count 10 > /tmp/out.json 2> /tmp/steps.txt
sed 's/^/COUNT /' /tmp/score270.txt
echo "==== functions at 270000"
bun --cpu-prof --cpu-prof-dir=/tmp/prof270 shape.mjs $PWD/terms 16 > /tmp/out.json 2> /tmp/steps.txt
DETAIL='final scoring,combining,smallest plan and comparison' node parts.mjs /tmp/prof270/*.cpuprofile "$(grep -c STEP /tmp/steps.txt)" 1
