#!/bin/bash
cd /private/tmp/claude-501/s/129028838289/scratchpad/tmp-academics; H=127.0.0.1:55433; O=postgresql://alakademia_owner:lab_owner_pw@$H
L=alakademia_test_academics_live; R=alakademia_test_academics_restored
psql -q $O/$L -f site-state.sql
psql -q $O/$L -c "SET alakademia.app_role='alakademia_app'" -f grants-2.sql
eval $(node --input-type=module -e "import * as age from '$PWD/backup/node_modules/age-encryption/dist/index.js'; const i = await age.generateIdentity(); console.log('export IDENTITY='+i+' RECIPIENT='+await age.identityToRecipient(i)); console.log('export OTHER='+await age.generateIdentity())")
export BACKUP_DATABASE_URL=postgresql://alakademia_backup:lab_backup_pw@$H/$L
rm -rf backup/out; mkdir -p backup/out/bad
new() { psql -q $O/postgres -c "drop database if exists $R with (force)" -c "create database $R"; }
echo "-- backup role writes"; psql $BACKUP_DATABASE_URL -c "delete from sessions" -c "update users set full_name='x'" 2>&1
echo "-- backup"; node backup/backup.mjs backup/out; F=$(ls backup/out/*.age)
grep -ac "0590000001" $F
echo "-- pg_dump stops in the middle"; KILL_DUMP=40 node backup/backup.mjs backup/out; ls backup/out
echo "-- wrong key"; new; IDENTITY=$OTHER OWNER_URL=$O/$R node backup/restore.mjs $F
echo "-- half a file"; head -c $(($(stat -f %z $F) / 2)) $F > backup/out/bad/half.dump.age; OWNER_URL=$O/$R node backup/restore.mjs backup/out/bad/half.dump.age; psql -At $O/$R -c "select count(*) from pg_tables where schemaname='public'"
echo "-- only the last 20 bytes missing"; head -c $(($(stat -f %z $F) - 20)) $F > backup/out/bad/cut.dump.age; OWNER_URL=$O/$R node backup/restore.mjs backup/out/bad/cut.dump.age; psql -At $O/$R -c "select count(*) from pg_tables where schemaname='public'"
echo "-- one changed byte"; cp $F backup/out/bad/byte.dump.age; printf '\x55' | dd of=backup/out/bad/byte.dump.age bs=1 seek=200000 conv=notrunc 2>/dev/null; OWNER_URL=$O/$R node backup/restore.mjs backup/out/bad/byte.dump.age
echo "-- good file"; new; OWNER_URL=$O/$R node backup/restore.mjs $F
psql -q $O/$R -c "SET alakademia.app_role='alakademia_app'" -f grants-2.sql
echo "-- rights and triggers after the restore"; A=postgresql://alakademia_app:lab_app_pw@$H/$R
psql $A -c "delete from audit_logs" -c "delete from users" -c "alter table audit_logs disable trigger all" -c "create table x()" 2>&1
psql $O/$R -c "delete from audit_logs" 2>&1
psql -At $O/$L -c "select count(*) from pg_trigger where not tgisinternal" ; psql -At $O/$R -c "select count(*) from pg_trigger where not tgisinternal"
