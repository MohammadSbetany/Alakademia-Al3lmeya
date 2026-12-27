-- All or nothing: Prisma saves each statement for itself without this
BEGIN;

-- 1. What the site remembers about itself, and the notes of the backup. Two tables, so that the backup role
-- can never change the check value of the secret
CREATE TABLE "site_state" (
    "name" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "site_state_pkey" PRIMARY KEY ("name")
);
CREATE TABLE "backup_notes" (
    "name" TEXT NOT NULL,
    "bytes" BIGINT NOT NULL,
    "saved_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "backup_notes_pkey" PRIMARY KEY ("name")
);

-- 2. For the cleanup
CREATE INDEX "login_attempts_attempted_at_idx" ON "login_attempts"("attempted_at");

-- 3. These two triggers look into another table with the rights of the caller. A temporary table with the same name
-- would come first and could say "this attempt still runs". pg_temp at the end stops this
ALTER FUNCTION refuse_late_answer() SET search_path = public, pg_temp;
ALTER FUNCTION refuse_late_practice_answer() SET search_path = public, pg_temp;

-- 4. All rights of the app role and the backup role. `npm run db:deploy` and the restore call it as the owner of the tables.
-- One call is one transaction: all rights, or the old ones.
-- A migration that adds a table where the site removes rows must replace this function with a longer list
CREATE FUNCTION set_site_rights(app text, backup text) RETURNS void LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
DECLARE
  -- The only tables from which the site removes rows. Everything else is history.
  -- book_upload_parts go with their upload, through the foreign key, which needs no right
  deletable constant text[] := ARRAY['sessions', 'login_attempts', 'rate_limit_locks', 'import_previews', 'book_uploads',
    'exam_intro_questions'];
  t record;
  rights text;
BEGIN
  IF app IS NULL OR backup IS NULL OR app = current_user OR backup = current_user OR app = backup THEN
    RAISE EXCEPTION 'The owner, the app and the backup need three different roles';
  END IF;
  -- No own tables, also no temporary ones. Only a warning when the owner of the tables does not own the database
  EXECUTE format('REVOKE CREATE, TEMPORARY ON DATABASE %I FROM PUBLIC, %I, %I', current_database(), app, backup);
  EXECUTE format('REVOKE CREATE ON SCHEMA public FROM PUBLIC, %I, %I', app, backup);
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
  EXECUTE format('GRANT INSERT, UPDATE ON public.backup_notes TO %I', backup);
END;
$$;
REVOKE ALL ON FUNCTION set_site_rights(text, text) FROM PUBLIC;

COMMIT;
