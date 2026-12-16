set -e
F=dist/src/adaptive/kv-unified-subtree.js T=dist/test/adaptive/kv-unified-subtree.test.js
npx tsc --noEmit && npm run build > /dev/null
node $T > as-is.txt 2>&1 && echo "STEPTEST as it is: $(grep -E '^# (tests|pass|fail)' as-is.txt | tr '\n' ' ')" || { echo "STEPTEST as it is FAILS"; tail -40 as-is.txt; exit 1; }
cp $F good.js
try() {
  cp good.js $F
  node -e 'const f=require("node:fs"),[p,a,b]=process.argv.slice(1),t=f.readFileSync(p,"utf8");if(t.split(a).length!==2)throw new Error("expected once: "+a);f.writeFileSync(p,t.replace(a,()=>b))' "$F" "$2" "$3"
  node $T > out.txt 2>&1 && echo "STEPTEST $1: PASSES, so nothing notices" || echo "STEPTEST $1: fails: $(grep -E '^not ok' out.txt | cut -c1-110 | tr '\n' ';')"
}
try "nothing skipped" "if (left.stack.at(-1) === right.stack.at(-1)) {" "if (false) {"
cp good.js $F
bash scripts/test-each-file.sh > suite.txt 2>&1 && echo "STEPTEST suite passes" || echo "STEPTEST suite: exit $?: $(grep -aE '^not ok|FAIL' suite.txt | cut -c1-120 | sort -u | head -20 | tr '\n' ';')"
for what in tests pass fail skipped todo; do echo "STEPTEST suite $what $(grep -aE "^# $what [0-9]+$" suite.txt | awk '{n+=$3} END {print n+0}')"; done
echo "STEPTEST files $(grep -acE '^# tests [0-9]+$' suite.txt)"
