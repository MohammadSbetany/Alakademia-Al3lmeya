#!/bin/sh
# Usage: run-live.sh <VAR=x ...> : fresh copy of the lab database, new server on 3177, load.mjs, stop
cd /private/tmp/claude-501/s/129028838289/scratchpad/tmp-academics
kill $(cat next.pid) 2>/dev/null; sleep 1
O=postgresql://alakademia_owner:lab_owner_pw@127.0.0.1:55433/postgres
psql -q $O -c 'drop database if exists alakademia_test_academics_live with (force)' -c 'create database alakademia_test_academics_live template alakademia_test_academics_seeded' 2>/dev/null
. ./env.sh; export "$@"
(cd lab && exec node node_modules/next/dist/bin/next start -p 3177) > next.log 2>&1 & 
sleep 5; lsof -ti tcp:3177 -sTCP:LISTEN > next.pid
(cd ${DIR:-.} && node ${SCRIPT:-load.mjs})
kill $(cat next.pid)
