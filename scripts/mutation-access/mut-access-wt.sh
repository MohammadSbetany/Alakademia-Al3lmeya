#!/bin/bash
# the tests of the worktree itself, with a database of its own
cd /private/tmp/claude-501/s/600476015816/scratchpad/wt/mut-access || exit 9
export TEST_DATABASE_URL=postgresql://alakademia:alakademia_local@localhost:13220/alakademia_test_lane_mut_access_0
exec node_modules/.bin/vitest run --reporter=default "$@"
