D=$(mktemp -d /private/tmp/claude-501/s/600476015816/scratchpad/pgXXXX); t=$(python3 -c 'import time;print(time.time())')
LC_ALL=C initdb -D $D/data -U boss -A trust --no-sync >/dev/null && LC_ALL=C pg_ctl -D $D/data -o "-p 55439 -c listen_addresses=127.0.0.1 -c unix_socket_directories='' -c fsync=off" -l $D/log -w start >/dev/null
psql -q -h 127.0.0.1 -p 55439 -U boss postgres -c "create role o login createdb" -c "create role a login"
python3 -c "import time;print('new cluster with two roles: %.1f s' % (time.time()-$t))"
pg_ctl -D $D/data -m immediate stop >/dev/null; rm -r $D
