-- How many students of each lecture have a status, without a look into the table. After four years this is 3 MB
CREATE INDEX "attendance_recorded" ON "attendance" ("lecture_id") WHERE status IS NOT NULL;
