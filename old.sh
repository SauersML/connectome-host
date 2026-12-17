set -euo pipefail
git clone -q https://github.com/anima-research/context-manager main
git -C main checkout -q bd96ae496b38ba4953c9ca8f9a044d2caafe6d93
cp -r main cols
(cd cols && git apply ../cols25.patch)
for way in main cols; do (cd $way && npm ci > npm.log 2>&1 || { grep error npm.log | head -30; exit 1; }); done
export WIDTH=6 SEED=0
mkdir -p /tmp/s
for size in 350000 200000; do
  node --max-old-space-size=10000 open-cost.mjs make main /tmp/s/$size $size | tail -1
  bun open-cost.mjs live main /tmp/s/$size 3 | tail -1
  for way in main cols; do
    cp -r /tmp/s/$size /tmp/s/$way$size
    echo "==== 6:0:$size $way"
    GROW=8000 FACTS=1 bun open-cost.mjs open $way /tmp/s/$way$size 13 > /tmp/$way$size.log
    grep 'FACT\|TOTAL\|STEP request' /tmp/$way$size.log | grep -v accepted | cut -c1-520
  done
done
