\timing on
\echo -- 1,000,000 old attempts: 800,000 failed, 200,000 successful, over 400 days
INSERT INTO login_attempts (id, phone_number, id_number_hmac, ip_address, attempted_at, successful)
SELECT gen_random_uuid(), '0599'||lpad((i%300000)::text,6,'0'), md5(i::text)||md5((i+1)::text), '198.51.100.'||(i%250), now() - (i%400)*interval '1 day' - interval '1 hour', i%5=0 FROM generate_series(1,1000000) i;
INSERT INTO rate_limit_locks (id, identifier, locked_until) SELECT gen_random_uuid(), 'phone:'||i, now()-interval '2 days' FROM generate_series(1,20000) i;
ANALYZE login_attempts;
\echo -- one batch of 5,000 without an index
DELETE FROM login_attempts WHERE id IN (SELECT id FROM login_attempts WHERE attempted_at < now()-interval '30 days' AND successful IS DISTINCT FROM true LIMIT 5000);
\echo -- nothing to delete (every hour), without an index
SELECT count(*) FROM (SELECT id FROM login_attempts WHERE attempted_at < now()-interval '900 days' LIMIT 5000) x;
CREATE INDEX login_attempts_attempted_at_idx ON login_attempts (attempted_at);
SELECT count(*) FROM (SELECT id FROM login_attempts WHERE attempted_at < now()-interval '900 days' LIMIT 5000) x;
\echo -- count of failures in the last hour, for the alarm
SELECT count(*) FROM login_attempts WHERE attempted_at > now()-interval '1 hour' AND successful = false;
DELETE FROM rate_limit_locks WHERE locked_until < now()-interval '1 day';
DO $$ DECLARE n int; r int := 0; BEGIN LOOP
 DELETE FROM login_attempts WHERE id IN (SELECT id FROM login_attempts WHERE attempted_at < now()-interval '30 days' AND successful IS DISTINCT FROM true ORDER BY attempted_at LIMIT 5000);
 GET DIAGNOSTICS n = ROW_COUNT; r := r+1; EXIT WHEN n = 0; END LOOP; RAISE NOTICE 'batches %', r; END $$;
DELETE FROM login_attempts WHERE attempted_at < now()-interval '12 months';
SELECT successful, count(*), min(attempted_at)::date FROM login_attempts GROUP BY 1;
SELECT pg_size_pretty(pg_total_relation_size('login_attempts'));
