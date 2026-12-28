#!/bin/zsh
# mut-grades-verify.sh <mutation file number> <id regex>
S=/private/tmp/claude-501/s/600476015816/scratchpad
rsync -a --delete $S/wt/mut-grades/tests/ $S/mut-grades-lab4/tests/; rsync -a $S/wt/mut-grades/src/ $S/mut-grades-lab4/src/
f=$S/mut-grades-v-$$.jsonl; rm -f $f
node $S/mut-grades-run.mjs $S/mut-grades-m$1.txt $f 4 "$2"; cat $f >> $S/mut-grades-verified.jsonl; rm -f $f
