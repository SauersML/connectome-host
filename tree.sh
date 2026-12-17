# tree.sh NAME: that version with the change, and its own source beside it
set -euo pipefail
base=
! [ newest = $1 ] || base=6fe34c3d2e126444f132f008fdaebb6a30ff3274
! [ old = $1 ] || base=bd96ae496b38ba4953c9ca8f9a044d2caafe6d93
! [ on542 = $1 ] || base=e1eb5bc56301b44fc3928f3d8735ab1a7d55770c
[ -n "$base" ] || exit 1
git clone -q https://github.com/anima-research/context-manager $1
cd $1
git fetch -q origin $base || true
git checkout -q $base
cp -r src main-src
git apply ../$1.patch
npm ci > npm.log 2>&1 || { grep error npm.log | head -30; exit 1; }
cp ../cols_judge.mjs ../mutate_cols.mjs .
echo "TREE $1 stands on $base"
