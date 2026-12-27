cd /private/tmp/claude-501/s/129028838289/scratchpad/tmp-academics
echo '"alakademia_app" "lab_app_pw"' > users.txt
O=postgresql://alakademia_owner:lab_owner_pw@127.0.0.1:55433/alakademia_test_academics_live
run() { printf '[databases]\n* = host=127.0.0.1 port=55433\n[pgbouncer]\nlisten_addr=127.0.0.1\nlisten_port=6543\nauth_type=plain\nauth_file=users.txt\npool_mode=transaction\nunix_socket_dir=\nmax_prepared_statements=200\n%s\n' "$2" > b.ini
 ./dl-pgb/pgbouncer-1.26.2/pgbouncer -q b.ini > pgb.log 2>&1 & B=$!; sleep 1; node pooler.mjs "$1"; kill $B; sleep 1; }
run "pooler default" ""
run "pooler ignores options" "ignore_startup_parameters = options"
BOSS="psql -q -h 127.0.0.1 -p 55433 -U boss postgres"
echo "-- the same three settings saved at the role"
PGPASSWORD=$(cat pwfile 2>/dev/null) $BOSS -c "ALTER ROLE alakademia_app SET TimeZone='UTC'" -c "ALTER ROLE alakademia_app SET lock_timeout='5s'" -c "ALTER ROLE alakademia_app SET idle_in_transaction_session_timeout='15s'"
run "pooler ignores options" "ignore_startup_parameters = options"
