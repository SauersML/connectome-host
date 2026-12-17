set -euo pipefail
git clone -q https://github.com/anima-research/context-manager pos
git -C pos checkout -q 6fe34c3d2e126444f132f008fdaebb6a30ff3274
(cd pos && git apply ../pos.patch)
cp -r pos terms
(cd terms && git apply ../terms.patch)
for way in terms pos; do (cd $way && npm ci > npm.log 2>&1) || { grep error $way/npm.log | head -30; exit 1; }; done
