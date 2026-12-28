#!/bin/bash
# The full check, only for the project manager: build, browser tests, unit tests, all integration tests.
#   BASE='postgresql://user:password@localhost:5432' (the login of .env.example)  docs/full-check.sh <worktree> <folder for logs>
# Never change the worktree while it runs, and never run it in the main folder. Every folder of integration tests is in one of four groups.
[ $# -eq 2 ] && [ -n "$BASE" ] || { echo 'BASE=... docs/full-check.sh <worktree> <folder for logs>'; exit 2; }
S=$(cd "$2" && pwd) || exit 1
mkdir "$S"/pm-full-check.lock || { echo 'already running'; exit 2; }; cd "$1" || exit 1; 
cat > playwright.split.config.ts <<'C'
import base from './playwright.config'
const server = base.webServer as { command: string }
export default { ...base, outputDir: `test-results/${process.env.E2E_PORT}`, webServer: { ...server, command: `npm run start -- --port ${process.env.E2E_PORT}` } }
C
trap 'rm -f playwright.split.config.ts; rmdir "$S"/pm-full-check.lock' EXIT
npm run build > "$S"/b12.log 2>&1; echo "build $?"
e(){ E2E_PORT=$2 E2E_DATABASE_URL="$BASE/alakademia_test_manager$3" npx playwright test -c playwright.split.config.ts --project=$1 --reporter=line > "$S"/e2e-$1.log 2>&1; echo "$1 $?"; grep -E '^ +[0-9]+ (passed|failed|flaky|skipped)|^ +\[' "$S"/e2e-$1.log | tail -8; }
# WebKit and Firefox run only some files, so one after the other they still end before the other two
e mobile 3171 _e2e & e desktop 3172 _f_e2e & { e webkit 3173 _w_e2e; e firefox 3174 _x_e2e; } & wait; uptime
t(){ TEST_DATABASE_URL="$BASE/alakademia_test_manager_$1" npx vitest run --project integration "${@:2}" > "$S"/m-$1.log 2>&1; grep -E 'Tests  |FAIL|Error:' "$S"/m-$1.log | sort -u | head -20 | sed "s/^/$1 /"; }
npx vitest run --project unit --maxWorkers=4 > "$S"/m-u.log 2>&1; grep -E 'Tests  |FAIL|Error:' "$S"/m-u.log | sort -u | sed 's/^/U /'
# Group b is everything that is in no other group, so a new folder cannot be forgotten
REST=$(ls tests/integration/*.test.ts* | grep -v built-server.test; ls -d tests/integration/*/ | grep -vE '/(academics|books|exam-taking|exams|grades|lectures|setup)/$')
t a tests/integration/academics/ tests/integration/built-server.test.ts & t b $REST & t c tests/integration/exams/ tests/integration/exam-taking/ & t d tests/integration/grades/ tests/integration/lectures/ tests/integration/books/ & wait; uptime
echo "files: $(find tests/integration -name '*.test.ts*' | wc -l) in all; ran: $(grep -hE 'Test Files' "$S"/m-[abcd].log)"
