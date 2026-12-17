set -euo pipefail
git clone -q https://github.com/anima-research/context-manager main
git -C main checkout -q 6fe34c3d2e126444f132f008fdaebb6a30ff3274
cp -r main plain
(cd main && npm ci > npm.log 2>&1)
attempt() { # tree, patches
  local way=$1 p; shift
  cp -r plain $way
  for p in "$@"; do git -C $way apply ../$p || return 1; done
  (cd $way && npm ci > npm.log 2>&1)
}
form=cols.patch
attempt cols $form || { grep error cols/npm.log | head -30; echo "THE SECOND FORM DOESN'T BUILD, the first is used"; mv cols failed; form=cols-first.patch; attempt cols $form; }
attempt price price.patch
attempt both $form price.patch
for way in cols price both; do echo "LINES $way: $(cd $way && git add -N . && git diff --numstat -- src | awk '{a+=$1; b+=$2} END {print "+" a " -" b}')"; done
