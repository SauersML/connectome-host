set -uo pipefail
mkdir -p "$OUT"
export WIDTH=6 SEED=0
for size in 200000 270000 350000; do
  for eps in 3000 1000; do echo "$size $eps"; done
done | xargs -P 2 -n 2 sh -c 'SHAPE=2 AGE=300 WARM=5 GAPS=6 GROW=4 SIZE=$0 EPS=$1 STEPS=1 MINUTES=3 timeout 240 bun shape.mjs "$PWD" 16 2> "$OUT/shape-$0-$1.txt" > /dev/null || echo "shape $0 $1 ended with an error"'
python3 tally.py "$OUT"/shape-*.txt
mkdir -p stores
node --max-old-space-size=9000 open-cost.mjs make . stores/made 350000 2> /dev/null | tail -1
bun open-cost.mjs live . stores/made 3 2> "$OUT/live-350000.txt" | grep TOTAL
GROW=8000 timeout 300 bun open-cost.mjs open . stores/made 13 2> "$OUT/open-350000.txt" | grep TOTAL
python3 tally.py "$OUT"/live-*.txt "$OUT"/open-*.txt
