#!/bin/sh
# Builds the generated migration again from the schema, applies everything to a fresh database, and checks for differences
export CHECKPOINT_DISABLE=1 DATABASE_URL=postgresql://alakademia:alakademia_local@localhost:5432/alakademia_test_exams_dev
M=prisma/migrations; A=20270301000000_question_bank_exams; B=20270301000100_question_bank_exams_rules; T=$(mktemp -d)
mv $M/$B $T/; rm -f $M/$A/migration.sql; rmdir $M/$A 2>/dev/null
npx prisma format >/dev/null 2>&1
npx prisma migrate diff --config shadow.config.ts --from-migrations $M --to-schema prisma/schema.prisma --script > $T/a.sql || exit 1
mkdir $M/$A && mv $T/a.sql $M/$A/migration.sql; mv $T/$B $M/
psql -q postgresql://alakademia:alakademia_local@localhost:5432/postgres -c 'drop database if exists alakademia_test_exams_dev' -c 'create database alakademia_test_exams_dev'
npx prisma migrate deploy 2>&1 | grep -E "success|rror"
npx prisma migrate diff --config shadow.config.ts --from-migrations $M --to-schema prisma/schema.prisma --exit-code 2>&1 | tail -2
npx prisma generate 2>&1 | grep -E "rror|Generated"
