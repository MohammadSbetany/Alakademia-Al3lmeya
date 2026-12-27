#!/bin/sh
# New lab database: migrations and rights as the owner, everything else as the app
cd /private/tmp/claude-501/s/129028838289/scratchpad/tmp-academics
O=postgresql://alakademia_owner:lab_owner_pw@127.0.0.1:55433
psql -q $O/postgres -c 'drop database if exists alakademia_test_academics_live with (force)' -c 'create database alakademia_test_academics_live'
(cd lab && DATABASE_URL=$O/alakademia_test_academics_live CHECKPOINT_DISABLE=1 npx prisma migrate deploy | tail -1)
psql -q $O/alakademia_test_academics_live -c "SET alakademia.app_role = 'alakademia_app'" -f grants.sql
. ./env.sh; rm -rf storage; cp live-seed.ts lab/live-seed.ts; sed -i '' "s#./lab/#./#g" lab/live-seed.ts
cd lab && node --import ./scripts/register-ts.mjs live-seed.ts "$1" && mv world.json ../world.json
