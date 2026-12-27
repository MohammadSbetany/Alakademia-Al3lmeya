# Recreates only my own live database, fills it, and starts the built site on 127.0.0.1:3139
set -e
cd "$(dirname "$0")"
export DATABASE_URL=postgresql://alakademia:alakademia_local@localhost:5432/alakademia_test_results_live HMAC_SECRET=only-for-tests-xxxxxxxxxxxxxxxxxxxxxx CHECKPOINT_DISABLE=1 STORAGE_DRIVER=local STORAGE_LOCAL_DIR=$PWD/.live-storage
[ -f live.pid ] && kill "$(cat live.pid)" 2>/dev/null || true; rm -f live.pid
sleep 1
psql postgresql://alakademia:alakademia_local@localhost:5432/postgres -qc 'DROP DATABASE IF EXISTS alakademia_test_results_live' -c 'CREATE DATABASE alakademia_test_results_live'
npx prisma migrate deploy 2>&1 | tail -1
node --import ./scripts/register-ts.mjs tests/ready/live-seed.ts 2>&1 | cut -c1-300 | tail -25
NODE_ENV=production nohup npx next start -H 127.0.0.1 -p 3139 > live.log 2>&1 &
sleep 4; lsof -tiTCP:3139 -sTCP:LISTEN > live.pid; cat live.pid
