set -euo pipefail
git clone -q https://github.com/anima-research/context-manager cols
cd cols
git checkout -q $1
cp -r src main-src
git apply ../$2
npm ci > npm.log 2>&1 || { grep error npm.log | head -30; exit 1; }
cp ../cols_judge.mjs .
for first in 1 1001 2001 3001; do (timeout 1200 bun cols_judge.mjs $first 16 > /tmp/judge$first.log 2>&1 || echo "ended early" >> /tmp/judge$first.log) & done
wait
for first in 1 1001 2001 3001; do echo "==== histories from $first"; tail -40 /tmp/judge$first.log | cut -c1-1100; done
