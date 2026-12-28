#!/bin/zsh
# runs test files (integration) unbroken in the worktree
cd /private/tmp/claude-501/s/600476015816/scratchpad/wt/mut-grades
TEST_DATABASE_URL=postgresql://alakademia:alakademia_local@localhost:5432/alakademia_test_lane_mut_grades_w npx vitest run --project integration "$@" 2>&1 | grep -v Deprecation | tail -40
