-- One first edition per subject. The generated unique index does not see two empty years as equal
CREATE UNIQUE INDEX book_editions_one_first ON book_editions (subject_id) WHERE start_year_id IS NULL;

-- An edition and its first file point at each other, so this is checked when the transaction ends
ALTER TABLE book_editions ALTER CONSTRAINT book_editions_current_file_id_id_fkey DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE book_editions ADD CONSTRAINT book_editions_title
  CHECK (title <> '' AND title = btrim(title) AND char_length(title) <= 100);
ALTER TABLE book_files ADD CONSTRAINT book_files_values
  CHECK (size_bytes BETWEEN 1 AND 524288000 AND page_count >= 1);
ALTER TABLE book_uploads ADD CONSTRAINT book_uploads_values
  CHECK (size_bytes BETWEEN 1 AND 524288000 AND page_count >= 1 AND pages_ready >= 0
    AND pages_ready <= coalesce(page_count, 0));
ALTER TABLE book_upload_parts ADD CONSTRAINT book_upload_parts_part CHECK (part BETWEEN 1 AND 100);
ALTER TABLE reading_positions ADD CONSTRAINT reading_positions_page CHECK (page >= 1);

-- Editions and files are never deleted, and a file never changes (4.10). The function is from spec 2
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['book_editions', 'book_files'] LOOP
    EXECUTE format('CREATE TRIGGER refuse_delete BEFORE DELETE ON %I
      FOR EACH ROW EXECUTE FUNCTION refuse_history_change()', t);
    EXECUTE format('CREATE TRIGGER refuse_truncate BEFORE TRUNCATE ON %I
      FOR EACH STATEMENT EXECUTE FUNCTION refuse_history_change()', t);
  END LOOP;
END;
$$;
CREATE TRIGGER refuse_update BEFORE UPDATE ON book_files
  FOR EACH ROW EXECUTE FUNCTION refuse_history_change();
