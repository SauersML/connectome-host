set -euo pipefail
export SHAPE=2 AGE=300 WARM=5 STEPS=1 MINUTES=9 GAPS=6 GROW=4
for way in main cols price both; do
  bun shape.mjs $PWD/$way 79 > /tmp/$way.json 2> /tmp/$way.txt || echo "RUN $way ended early"
  node table.mjs /tmp/$way.json
  node -e 'const r=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));console.log("SENT",process.argv[1],r.messages,"messages, checksum",r.digest,"plans",r.plans)' /tmp/$way.json
done
