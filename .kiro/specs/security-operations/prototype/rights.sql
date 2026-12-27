-- Goes into a migration. Called by the deployment command and after a restore, as the owner of the tables
CREATE TABLE site_state (
  name text PRIMARY KEY, -- 'secret_check', 'cleanup'
  value text NOT NULL,
  updated_at timestamptz(3) NOT NULL
);
CREATE TABLE backup_notes (
  name text PRIMARY KEY, -- 'database', 'daily:2026-12-27', 'monthly:2026-12', 'book:<file id>'
  bytes bigint NOT NULL,
  saved_at timestamptz(3) NOT NULL
);
CREATE INDEX login_attempts_attempted_at_idx ON login_attempts (attempted_at);

CREATE FUNCTION set_site_rights(app text, backup text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  -- The only tables from which the site removes rows. Everything else is history
  deletable constant text[] := ARRAY['sessions', 'login_attempts', 'rate_limit_locks', 'import_previews', 'book_uploads',
    'exam_intro_questions'];
  t record;
  rights text;
BEGIN
  IF app = current_user OR backup = current_user OR app = backup THEN
    RAISE EXCEPTION 'The owner, the app and the backup need three different roles';
  END IF;
  EXECUTE format('REVOKE CREATE ON SCHEMA public FROM %I, %I', app, backup);
  EXECUTE format('GRANT USAGE ON SCHEMA public TO %I, %I', app, backup);
  EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, %I, %I', app, backup);
  EXECUTE format('GRANT SELECT ON ALL TABLES IN SCHEMA public TO %I, %I', app, backup);
  FOR t IN
    SELECT c.relname, EXISTS (
      SELECT 1 FROM pg_trigger g JOIN pg_proc p ON p.oid = g.tgfoid
      WHERE g.tgrelid = c.oid AND p.proname IN ('refuse_history_change', 'prevent_audit_modifications')
        AND g.tgtype & 16 > 0 AND g.tgattr = '' AND g.tgqual IS NULL -- UPDATE, of every column and every row
    ) AS never_changes
    FROM pg_class c
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p')
      AND c.relname NOT IN ('_prisma_migrations', 'backup_notes')
  LOOP
    rights := 'INSERT';
    IF NOT t.never_changes THEN rights := rights || ', UPDATE'; END IF;
    IF t.relname = ANY (deletable) THEN rights := rights || ', DELETE'; END IF;
    EXECUTE format('GRANT %s ON public.%I TO %I', rights, t.relname, app);
  END LOOP;
  EXECUTE format('GRANT INSERT, UPDATE ON backup_notes TO %I', backup);
END $$;
