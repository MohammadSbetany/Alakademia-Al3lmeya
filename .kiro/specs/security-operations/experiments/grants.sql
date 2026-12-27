-- Run as the owner of the tables. The name of the app role is in the setting alakademia.app_role
DO $$
DECLARE app text := current_setting('alakademia.app_role'); t record; rights text;
BEGIN
  EXECUTE format('GRANT USAGE ON SCHEMA public TO %I', app);
  EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', app);
  FOR t IN
    SELECT c.oid, c.relname,
      EXISTS (SELECT 1 FROM pg_trigger g JOIN pg_proc p ON p.oid = g.tgfoid WHERE g.tgrelid = c.oid
        AND p.proname IN ('refuse_history_change', 'prevent_audit_modifications') AND g.tgtype & 8 > 0) AS no_delete,
      EXISTS (SELECT 1 FROM pg_trigger g JOIN pg_proc p ON p.oid = g.tgfoid WHERE g.tgrelid = c.oid
        AND p.proname IN ('refuse_history_change', 'prevent_audit_modifications') AND g.tgtype & 16 > 0
        AND g.tgattr = '' AND g.tgqual IS NULL) AS no_update
    FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p')
  LOOP
    rights := CASE WHEN t.relname = '_prisma_migrations' THEN 'SELECT' ELSE 'SELECT, INSERT'
      || CASE WHEN t.no_update THEN '' ELSE ', UPDATE' END || CASE WHEN t.no_delete THEN '' ELSE ', DELETE' END END;
    EXECUTE format('GRANT %s ON public.%I TO %I', rights, t.relname, app);
  END LOOP;
END $$;
