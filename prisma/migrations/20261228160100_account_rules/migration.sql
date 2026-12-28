-- All or nothing: Prisma saves each statement for itself without this
BEGIN;
-- A migration that waits for a table lets everybody behind it wait too
SET LOCAL lock_timeout = '10s';

-- 1. What the login compares. normalizeName(), normalizePhoneNumber() and extractLast4Digits() write exactly this.
-- A phone number in another form would lock its person out without a word
ALTER TABLE users
  ADD CONSTRAINT users_name CHECK (full_name <> '' AND full_name = btrim(full_name)),
  ADD CONSTRAINT users_phone CHECK (phone_number ~ '^05[0-9]{8}$'),
  ADD CONSTRAINT users_last4 CHECK (id_number_last4 ~ '^[0-9]{4}$');

-- 2. The role of an account never changes: no mistake in the code can make a student an admin.
-- The function exists since academic-structure
CREATE TRIGGER refuse_new_role BEFORE UPDATE OF role ON users FOR EACH ROW
  WHEN (NEW.role IS DISTINCT FROM OLD.role) EXECUTE FUNCTION refuse_history_change();

COMMIT;
