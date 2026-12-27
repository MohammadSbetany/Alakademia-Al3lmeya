-- Every statement of the list must be refused. Runs in one transaction that is taken back
BEGIN;
INSERT INTO users (id, full_name, phone_number, id_number_hmac, id_number_last4, role, updated_at) VALUES ('00000000-0000-0000-0000-000000000001','a','0599000000','h','0000','ADMIN',now());
INSERT INTO academic_years (id,start_date,end_date,semester1_start,semester1_end,semester2_start,semester2_end,updated_at) VALUES ('00000000-0000-0000-0000-000000000002','2026-09-01','2027-06-30','2026-09-01','2027-01-15','2027-02-01','2027-06-30',now());
INSERT INTO subjects (id,name,updated_at) VALUES ('00000000-0000-0000-0000-000000000003','x',now());
INSERT INTO offerings (id,subject_id,academic_year_id,semester,updated_at) VALUES ('00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000002','FIRST',now()), ('00000000-0000-0000-0000-000000000014','00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000002','SECOND',now());
INSERT INTO classes (id,name,academic_year_id,study_year,updated_at) VALUES ('00000000-0000-0000-0000-000000000005','k','00000000-0000-0000-0000-000000000002',1,now());
INSERT INTO student_actions (id,student_id,recorded_by_id,created_at) VALUES ('00000000-0000-0000-0000-000000000006','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001',now());
INSERT INTO class_memberships (id,student_id,class_id,kind,started_on,start_action_id,opened_at,updated_at) VALUES ('00000000-0000-0000-0000-000000000007','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000005','MAIN','2026-09-01','00000000-0000-0000-0000-000000000006',now(),now());
INSERT INTO enrollments (id,student_id,membership_id,offering_id,counted_study_year,counted_year_source,started_on,start_action_id,updated_at) VALUES ('00000000-0000-0000-0000-000000000008','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000007','00000000-0000-0000-0000-000000000004',1,'CLASS','2026-09-01','00000000-0000-0000-0000-000000000006',now());
INSERT INTO exams (id,offering_id,type,percentage,created_at,updated_at) VALUES ('00000000-0000-0000-0000-000000000009','00000000-0000-0000-0000-000000000004','MIDTERM',40,now(),now()), ('00000000-0000-0000-0000-000000000019','00000000-0000-0000-0000-000000000014','MIDTERM',40,now(),now());
CREATE FUNCTION pg_temp.e(n int, v numeric, o numeric, exam uuid DEFAULT NULL) RETURNS void LANGUAGE sql AS $$ INSERT INTO entered_grades VALUES (gen_random_uuid(),'00000000-0000-0000-0000-000000000008','00000000-0000-0000-0000-000000000004',exam,n,v,o,'00000000-0000-0000-0000-000000000001',now()) $$;
CREATE FUNCTION pg_temp.d(n int, p numeric, t numeric, moved uuid DEFAULT NULL) RETURNS void LANGUAGE sql AS $$ INSERT INTO exam_result_decisions VALUES (gen_random_uuid(),'00000000-0000-0000-0000-000000000008','00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000009',n,'USED',NULL,moved,p,t,'00000000-0000-0000-0000-000000000001',now()) $$;
CREATE FUNCTION pg_temp.r(n int[]) RETURNS void LANGUAGE sql AS $$ INSERT INTO semester_recitations VALUES (gen_random_uuid(),'00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','FIRST','00000000-0000-0000-0000-000000000005',1,n::smallint[],'PASSED','2026-10-01','00000000-0000-0000-0000-000000000001',now(),now(),NULL) $$;
CREATE FUNCTION pg_temp.release() RETURNS void LANGUAGE sql AS $$ INSERT INTO grade_releases VALUES (gen_random_uuid(),'00000000-0000-0000-0000-000000000008',now(),'00000000-0000-0000-0000-000000000001',NULL,NULL) $$;
SELECT pg_temp.e(1, 17, 20), pg_temp.e(1, 30, 40, '00000000-0000-0000-0000-000000000009'), pg_temp.d(1, 0, 20), pg_temp.r('{1,60}'), pg_temp.release();
INSERT INTO required_hizb VALUES (1,'FIRST','{60}','00000000-0000-0000-0000-000000000001',now());
DO $$
DECLARE s text; ok int := 0;
BEGIN
  FOREACH s IN ARRAY ARRAY[
    'SELECT pg_temp.e(1, 5, 20)', 'SELECT pg_temp.e(1, 5, 40, ''00000000-0000-0000-0000-000000000009'')', 'SELECT pg_temp.e(2, 21, 20)', 'SELECT pg_temp.e(2, -1, 20)', 'SELECT pg_temp.e(2, 0, 0)', 'SELECT pg_temp.e(2, 5, 101)',
    'SELECT pg_temp.e(1, 5, 40, ''00000000-0000-0000-0000-000000000019'')', -- An exam of another offering
    'SELECT pg_temp.d(1, 0, 20)', 'SELECT pg_temp.d(2, 1, 20)', 'SELECT pg_temp.d(2, 21, 20, ''00000000-0000-0000-0000-000000000008'')', 'SELECT pg_temp.d(2, 0, 0)',
    'SELECT pg_temp.release()', 'UPDATE grade_releases SET ended_at = now()', 'UPDATE grade_releases SET released_at = now() + interval ''1 day''',
    'SELECT pg_temp.r(''{2}'')', 'UPDATE semester_recitations SET hizb_numbers = ''{61}''', 'UPDATE semester_recitations SET semester = ''SECOND''',
    'UPDATE required_hizb SET numbers = ''{}''', 'UPDATE required_hizb SET numbers = ''{0}''', 'UPDATE required_hizb SET numbers = ''{61}''',
    'UPDATE academic_years SET pass_mark = 0', 'UPDATE academic_years SET pass_mark = 101', 'UPDATE offerings SET activities_percentage = 100.01',
    'UPDATE entered_grades SET value = 1', 'DELETE FROM entered_grades', 'UPDATE exam_result_decisions SET points = 0', 'DELETE FROM exam_result_decisions', 'DELETE FROM grade_releases', 'DELETE FROM semester_recitations', 'DELETE FROM required_hizb',
    'TRUNCATE entered_grades', 'TRUNCATE exam_result_decisions', 'TRUNCATE grade_releases', 'TRUNCATE semester_recitation_changes'] LOOP
    BEGIN
      EXECUTE s; RAISE WARNING 'NOT REFUSED: %', s;
    EXCEPTION WHEN check_violation OR unique_violation OR foreign_key_violation OR restrict_violation OR raise_exception THEN ok := ok + 1;
    END;
  END LOOP;
  UPDATE grade_releases SET ended_at = now(), ended_by_id = '00000000-0000-0000-0000-000000000001'; -- Allowed once
  PERFORM pg_temp.release(); -- A new release after the end
  RAISE NOTICE '% refused', ok;
END $$;
DO $$ BEGIN UPDATE grade_releases SET ended_at = NULL, ended_by_id = NULL WHERE ended_at IS NOT NULL; RAISE WARNING 'NOT REFUSED: open again'; EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'an ended release stays ended: %', SQLERRM; END $$;
ROLLBACK;
