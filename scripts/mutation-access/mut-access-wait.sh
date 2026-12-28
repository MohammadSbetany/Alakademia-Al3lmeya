#!/bin/bash
S=/private/tmp/claude-501/s/600476015816/scratchpad
for k in $(seq 17); do [ $(grep -c "" $S/mut-access-results.txt) -ge $1 ] && break; sleep 10; done
grep -c "" $S/mut-access-results.txt
tail -n +89 $S/mut-access-results.txt | grep -E "NOT CAUGHT|NO FAIL|BAD" | cut -c1-250
wc -l $S/mut-access-hits-*; uptime | sed 's/.*load/load/'
