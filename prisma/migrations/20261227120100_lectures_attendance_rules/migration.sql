-- One scheduled lecture per offering, day and start time, also for parallel requests (2.5)
CREATE UNIQUE INDEX lectures_one_per_start
  ON lectures (offering_id, day, start_time) WHERE status = 'SCHEDULED';

-- The same day, so the end is after the start (2.4). TIME also knows 24:00, which no page can enter
ALTER TABLE lectures ADD CONSTRAINT lectures_times CHECK (end_time > start_time AND end_time < '24:00');

-- Nothing is ever deleted (4.12). The function comes from academic-structure
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['lectures', 'attendance', 'attendance_values'] LOOP
    EXECUTE format('CREATE TRIGGER refuse_delete BEFORE DELETE ON %I
      FOR EACH ROW EXECUTE FUNCTION refuse_history_change()', t);
    EXECUTE format('CREATE TRIGGER refuse_truncate BEFORE TRUNCATE ON %I
      FOR EACH STATEMENT EXECUTE FUNCTION refuse_history_change()', t);
  END LOOP;
END;
$$;
CREATE TRIGGER refuse_update BEFORE UPDATE ON attendance_values
  FOR EACH ROW EXECUTE FUNCTION refuse_history_change();
