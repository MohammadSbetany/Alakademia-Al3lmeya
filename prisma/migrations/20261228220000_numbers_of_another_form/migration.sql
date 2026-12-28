-- All or nothing: Prisma saves each statement for itself without this
BEGIN;
-- A migration that waits for a table lets everybody behind it wait too
SET LOCAL lock_timeout = '10s';

-- What the login compares: exactly the forms of normalizePhoneNumber() and extractLast4Digits(). A number in another form
-- would lock its person out without a word. The migration account_rules has the same names with the usual numbers only
-- (05 and 8 digits), so its two rules are replaced where they exist
ALTER TABLE users
  DROP CONSTRAINT IF EXISTS users_phone,
  DROP CONSTRAINT IF EXISTS users_last4,
  ADD CONSTRAINT users_phone CHECK (phone_number ~ '^(05[0-9]{8}|[+][1-9][0-9]{7,14})$' AND phone_number !~ '^[+]97[02]'),
  ADD CONSTRAINT users_last4 CHECK (id_number_last4 ~ '^[0-9A-Z]{3,4}$');

COMMIT;
