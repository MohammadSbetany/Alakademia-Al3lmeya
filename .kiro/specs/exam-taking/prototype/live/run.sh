#!/bin/sh
# Usage: live/run.sh <students> <script.mjs>: fresh database, production server on port 3207, one script, stop
cd "$(dirname "$0")/.." && . live/env.sh
psql -q postgresql://alakademia:alakademia_local@localhost:5432/postgres -c 'drop database if exists alakademia_test_taking_live with (force)' -c 'create database alakademia_test_taking_live template alakademia_test_taking_dev'
npx next start -p 3207 > next.log 2>&1 & PID=$!
sleep 2
node --import ./scripts/register-ts.mjs live/seed.ts "$1" && node "$2"
kill $PID
