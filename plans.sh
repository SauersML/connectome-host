set -uo pipefail
for tree in on542 newest old; do
  bash tree.sh $tree || exit 1
  echo "==== wrong on purpose, $tree"
  (cd $tree && node mutate_cols.mjs 0.05) || echo "WRONG ON PURPOSE ended early"
  for first in 1 1001 2001 3001; do (cd $tree && timeout 640 bun cols_judge.mjs $first 9 > /tmp/$tree$first.log 2>&1 || echo "ended early" >> /tmp/$tree$first.log) & done
  wait
  for first in 1 1001 2001 3001; do echo "==== $tree, histories from $first"; tail -30 /tmp/$tree$first.log | cut -c1-1000; done
done
