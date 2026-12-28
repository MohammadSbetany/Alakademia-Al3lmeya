-- All or nothing: Prisma saves each statement for itself without this
BEGIN;
-- A migration that waits for a table lets everybody behind it wait too
SET LOCAL lock_timeout = '10s';

-- What the login compares: exactly the forms of normalizePhoneNumber() and extractLast4Digits(). A number in another form
-- would lock its person out without a word. They replace the two rules of the migration account_rules with the same
-- names, which know only the usual numbers (05 and 8 digits)
ALTER TABLE users
  DROP CONSTRAINT users_phone,
  DROP CONSTRAINT users_last4,
  ADD CONSTRAINT users_phone CHECK (phone_number ~ '^(05[0-9]{8}|[+][1-9][0-9]{7,14})$' AND phone_number !~ '^[+]97[02]'),
  ADD CONSTRAINT users_last4 CHECK (id_number_last4 ~ '^[0-9A-Z]{3,4}$');

COMMIT;
