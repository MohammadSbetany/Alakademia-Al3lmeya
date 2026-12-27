cd /private/tmp/claude-501/s/129028838289/scratchpad/tmp-academics
./dl-age/age/age-keygen -pq -o keys.txt 2>&1 | cut -c1-60 || ./dl-age/age/age-keygen -o keys.txt
R=$(./dl-age/age/age-keygen -y keys.txt); echo "recipient length ${#R}"
rm -rf backup/out2; mkdir backup/out2
RECIPIENT=$R BACKUP_DATABASE_URL=postgresql://alakademia_backup:lab_backup_pw@127.0.0.1:55433/alakademia_test_academics_live node backup/backup.mjs backup/out2
F=$(ls backup/out2/*.age); ./dl-age/age/age -d -i keys.txt $F | pg_restore -l | tail -2
