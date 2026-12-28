#!/bin/bash
# wait until the results have N lines or 170 s are over; print the new uncaught ones
S=/private/tmp/claude-501/s/600476015816/scratchpad
for k in $(seq 17); do [ $(grep -c "" $S/mut-access-results.txt) -ge $1 ] && break; sleep 10; done
grep -c "" $S/mut-access-results.txt
grep -E "NOT CAUGHT|NO FAIL|BAD" $S/mut-access-results.txt | cut -c1-250
