#!/bin/zsh
cd /private/tmp/claude-501/s/129028838289/scratchpad/wt/review-exams
TEST_DATABASE_URL=postgresql://alakademia:alakademia_local@localhost:5432/alakademia_test_reviewbooks npx vitest run "$@"
