-- All or nothing: Prisma saves each statement for itself without this
BEGIN;

-- An account is never deleted, only deactivated. The app role has no right to delete, and a foreign key stops the delete
-- of an account with history. This also stops the owner of the tables for an account without any history, whose
-- sessions and reading positions would go with it. The function exists since academic-structure
CREATE TRIGGER refuse_delete BEFORE DELETE ON users
  FOR EACH ROW EXECUTE FUNCTION refuse_history_change();
CREATE TRIGGER refuse_truncate BEFORE TRUNCATE ON users
  FOR EACH STATEMENT EXECUTE FUNCTION refuse_history_change();

COMMIT;
