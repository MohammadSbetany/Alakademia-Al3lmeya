#!/bin/bash
# usage: mut-access-t.sh <copy 1..3> <vitest args...>
n=$1; shift
cd /private/tmp/claude-501/s/600476015816/scratchpad/mut-access-w$n || exit 9
export TEST_DATABASE_URL=postgresql://alakademia:alakademia_local@localhost:13220/alakademia_test_lane_mut_access_$n
export NEXT_TELEMETRY_DISABLED=1
exec node_modules/.bin/vitest run --reporter=default "$@"
