#!/bin/bash
# Usage: flood-test.sh <flood rate a second, or 0>
cd /private/tmp/claude-501/s/129028838289/scratchpad/tmp-academics
kill $(cat next.pid) 2>/dev/null; sleep 1; export PGPASSWORD=lab_owner_pw
q() { psql -q -h 127.0.0.1 -p 55433 -U alakademia_owner "$@"; }
q postgres -c 'drop database if exists alakademia_test_academics_live with (force)' -c 'create database alakademia_test_academics_live template alakademia_test_academics_seeded'
q alakademia_test_academics_live -c "delete from sessions where user_id in (select id from users where role='STUDENT')" -f sessions.sql
. ./env.sh; (cd lab && LAB_VISITOR_MAX=3000 exec node node_modules/next/dist/bin/next start -p 3138) > next.log 2>&1 &
sleep 5; lsof -ti tcp:3138 -sTCP:LISTEN > next.pid
LOGGED_IN=1 SPREAD=20000 SAVES=${SAVES:-40} PAUSE=${PAUSE:-1000} node load2.mjs > students.txt & S=$!
if [ "$1" != 0 ]; then sleep 26; node flood.mjs $1 ${SECONDS_OF_FLOOD:-25}; fi
wait $S; cat students.txt; sysctl -n vm.loadavg; grep -c Error next.log
