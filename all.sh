red=0
for part in same whole calm; do
  mkdir $part && cp *.patch *.mjs *.py pr.sh $part/ && (cd $part && PART=$part bash pr.sh) || red=1
  node -e "require('fs').rmSync('$part', { recursive: true, force: true })"
done
[ $red = 0 ] && echo "EVERY PART IS GREEN" || echo "ONE PART IS RED"
exit $red
