set -euo pipefail
git clone -q https://github.com/anima-research/context-manager main
git -C main checkout -q 6fe34c3d2e126444f132f008fdaebb6a30ff3274
for way in cols price both; do cp -r main $way; done
(cd cols && git apply ../cols.patch && cp ../first-label-pool.test.ts test/adaptive/)
(cd price && git apply ../price.patch)
(cd both && git apply ../cols.patch && git apply ../price.patch)
for way in main cols price both; do (cd $way && npm ci > npm.log 2>&1 || { tail -30 npm.log; exit 1; }); done
for way in cols price both; do echo "LINES $way: $(cd $way && git add -N . && git diff --numstat -- src | awk '{a+=$1; b+=$2} END {print "+" a " -" b}')"; done
