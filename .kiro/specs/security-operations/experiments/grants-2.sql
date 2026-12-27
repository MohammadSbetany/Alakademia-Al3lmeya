-- Run as the owner of the tables. The name of the app role is in the setting alakademia.app_role
DO $$
DECLARE app text := current_setting('alakademia.app_role');
  -- The only tables from which the app removes rows. Everything else is history
  deletable text[] := ARRAY['sessions', 'login_attempts', 'rate_limit_locks', 'import_previews', 'book_uploads', 'exam_intro_questions']; t record; rights text;
BEGIN
  EXECUTE format('GRANT USAGE ON SCHEMA public TO %I', app);
  EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', app);
  FOR t IN
    SELECT c.oid, c.relname,
      EXISTS (SELECT 1 FROM pg_trigger g JOIN pg_proc p ON p.oid = g.tgfoid WHERE g.tgrelid = c.oid
        AND p.proname IN ('refuse_history_change', 'prevent_audit_modifications') AND g.tgtype & 16 > 0
        AND g.tgattr = '' AND g.tgqual IS NULL) AS no_update
    FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p')
  LOOP
    rights := CASE WHEN t.relname = '_prisma_migrations' THEN 'SELECT' ELSE 'SELECT, INSERT'
      || CASE WHEN t.no_update THEN '' ELSE ', UPDATE' END || CASE WHEN t.relname = ANY (deletable) THEN ', DELETE' ELSE '' END END;
    EXECUTE format('GRANT %s ON public.%I TO %I', rights, t.relname, app);
  END LOOP;
END $$;
