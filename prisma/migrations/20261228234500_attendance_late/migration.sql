-- "متأخر": a student who came late (lectures-attendance 7.1). Only a new value: nothing that is saved changes
ALTER TYPE "AttendanceStatus" ADD VALUE 'LATE' BEFORE 'ABSENT';
