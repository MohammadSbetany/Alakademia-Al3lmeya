-- All or nothing: Prisma saves each statement for itself without this
BEGIN;

-- 1. The rule for comparing texts in a search. The same one is foldText() in src/lib/arabic/search.ts, which explains it.
-- It needs no extension, and the result depends on no language setting of the server
CREATE FUNCTION fold_text(value text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE
RETURN btrim(regexp_replace(
  translate(
    regexp_replace(
      normalize(value, NFKD) COLLATE "C",
      '[\u00AD\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFE00-\uFE0F\uFEFF\uFFF0-\uFFFB\U000E0000-\U000E0FFF\u0300-\u036F\u0610-\u061A\u0640\u064B-\u065F\u0670\u06D6-\u06ED\u0890-\u089F\u08CA-\u08FF\u1AB0-\u1AFF\u1DC0-\u1DFF\u20D0-\u20FF\uFE20-\uFE2F]',
      '', 'g'
    ),
    U&'\0671\0649\0629\06CC\06A9' || '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹ABCDEFGHIJKLMNOPQRSTUVWXYZ',
    U&'\0627\064A\0647\064A\0643' || '01234567890123456789abcdefghijklmnopqrstuvwxyz'
  ),
  '[\u0001-\u0020\u007F-\u00A0\u1680\u2028\u2029\u2800]+', ' ', 'g'
), ' ');

-- 2. Generated columns: PostgreSQL fills them for the rows that exist, and keeps them in step whoever writes the name.
-- No index: a search in the middle of a text could only use pg_trgm, an extension that not every host allows,
-- and without it a search among 12,000 accounts takes about 5 ms (39 ms with ILIKE before)
ALTER TABLE users ADD COLUMN search_name text COLLATE "C" NOT NULL GENERATED ALWAYS AS (fold_text(full_name)) STORED;
ALTER TABLE subjects ADD COLUMN search_name text COLLATE "C" NOT NULL GENERATED ALWAYS AS (fold_text(name)) STORED;

-- 3. The search of the questions had the same rule without ى, ؤ, ئ and ة. Its lines are the text and the options
UPDATE questions q SET search_text = (
  SELECT string_agg(fold_text(line), E'\n' ORDER BY n) FROM regexp_split_to_table(q.search_text, E'\n') WITH ORDINALITY AS t (line, n)
);

COMMIT;
