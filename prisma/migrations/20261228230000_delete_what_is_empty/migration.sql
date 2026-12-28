-- All or nothing: Prisma saves each statement for itself without this
BEGIN;
-- A migration that waits for a table lets everybody behind it wait too
SET LOCAL lock_timeout = '10s';

-- 1. A class, subject or academic year that was created by mistake may be deleted while nothing belongs to it
-- (academic-structure, Requirement 22). History stays protected: the trigger refuses while any row of any table points
-- to the row, through every foreign key that exists now or later, also one with ON DELETE CASCADE.
-- PostgreSQL locks the row before it runs the trigger, and a new row that points to it waits for this lock
CREATE FUNCTION refuse_delete_in_use() RETURNS trigger LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
DECLARE
  k record;
  used boolean;
BEGIN
  FOR k IN
    SELECT n.nspname, t.relname, (
      SELECT string_agg(format('r.%I = ($1).%I', f.attname, p.attname), ' AND ')
      FROM unnest(c.conkey, c.confkey) AS pair (own, other)
      JOIN pg_attribute f ON f.attrelid = c.conrelid AND f.attnum = pair.own
      JOIN pg_attribute p ON p.attrelid = c.confrelid AND p.attnum = pair.other
    ) AS same
    FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE c.contype = 'f' AND c.confrelid = TG_RELID
  LOOP
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I.%I r WHERE %s)', k.nspname, k.relname, k.same) INTO used USING OLD;
    IF used THEN
      RAISE EXCEPTION 'History cannot be deleted or rewritten: % on %, because % has a row that points to it',
        TG_OP, TG_TABLE_NAME, k.relname;
    END IF;
  END LOOP;
  RETURN OLD;
END;
$$;

-- The same name as on every other table with history. refuse_truncate stays as it is
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['academic_years', 'classes', 'subjects'] LOOP
    EXECUTE format('DROP TRIGGER refuse_delete ON %I', t);
    EXECUTE format('CREATE TRIGGER refuse_delete BEFORE DELETE ON %I
      FOR EACH ROW EXECUTE FUNCTION refuse_delete_in_use()', t);
  END LOOP;
END;
$$;

-- 2. The app role may delete from these three tables too. Everything else is the same as before.
-- `npm run db:deploy` calls the function after the migrations
CREATE OR REPLACE FUNCTION set_site_rights(app text, backup text) RETURNS void LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
DECLARE
  -- The only tables from which the site removes rows. Everything else is history.
  -- book_upload_parts go with their upload, through the foreign key, which needs no right
  deletable constant text[] := ARRAY['sessions', 'login_attempts', 'rate_limit_locks', 'import_previews', 'book_uploads',
    'exam_intro_questions',
    -- Only empty ones: their trigger refuse_delete stops everything else
    'academic_years', 'classes', 'subjects'];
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

COMMIT;
