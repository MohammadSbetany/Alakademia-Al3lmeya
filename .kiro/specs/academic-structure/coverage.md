# Coverage of academic-structure

Task 57, 2026-12-27: for each of the 254 criteria, the code and the test were read. All 254 have a proof; "not proved" would stand in the row.
The files are in `tests/`, without their ending. `%s`, `%j` and `$...` stand for the cases of a table in the test.

Checked with this work: 4.6 and 8.7 were missing on two forms and are built now. 8.10 was wrong for a membership with a year result (found by the random test with 40 seeds). New tests: 4.6, 7.15, 8.7, 8.10, 8.11, 18.1, 18.6, 19.4 and 19.8 to 19.11.

| Criterion | Proof |
|---|---|
| 1.1 | `unit/components/warning-dialog`: has the title, the question and both buttons, and every warning under its student; `e2e/academic-structure`: admin creates a year, subjects and a class with a warning, and assigns a teacher |
| 1.2 | `unit/i18n/messages`: has every warning under its code; `unit/i18n/warnings`: warningText > fills in the text of %s (each code) |
| 1.3 | `unit/components/warning-dialog`: sends the same input with the fingerprints after "continue"; `integration/academics/add-students`: W1 and W8 from subjects with other classes |
| 1.4 | `unit/components/warning-dialog`: sends nothing after "back", and the form keeps its values; `e2e/class-students`: admin adds students with a warning, records a leaving and undoes it |
| 1.5 | `integration/academics/classes`: shows W2, W3 and W4 together, and saves with their confirmation |
| 1.6 | `integration/academics/class-subjects`: shows W2 and W4 for the class, and W1, W8 and W9 under the name of each student; `integration/academics/class-subjects`: keeps the confirmation of the others when a student is taken out; `unit/components/warning-dialog`: takes a student out, with their warnings |
| 1.7 | `integration/academics/change`: saves nothing when the answer is an error or a warning; `integration/academics/permission-matrix`: Server Actions > %s (every action) |
| 1.8 | `unit/academics/warnings`: is not accepted for the same warning of another student, or of the whole action; `integration/academics/class-subjects`: does not accept a confirmation for an older number of students; `e2e/class-students`: a warning that changed while the dialog was open is shown again |
| 1.9 | `integration/academics/assignments`: shows W9 for a deactivated teacher; `integration/academics/single-subjects`: W1, W4, W8, W9 and W18 together, saved with the entry |
| 1.10 | `unit/components/warning-dialog`: has no "continue" for an error |
| 1.11 | `unit/academics/warnings`: goes on with W13 and W24 only; `integration/academics/automatic`: stops for %s, and the student keeps the result and waits |
| 1.12 | `unit/academics/warnings`: does not read a confirmation; `unit/components/warning-dialog`: gives a teacher no button to go on; `integration/academics/permission-matrix`: Server Actions > %s (every action) |
| 2.1 | `integration/academics/years-subjects`: the form for a new year > follows the latest year: %s; `integration/academics/pages-structure`: fills in the form for a new year, with two dates empty |
| 2.2 | `integration/academics/years-subjects`: saves the year with its two semesters and one audit entry |
| 2.3 | `integration/academics/years-subjects`: the form for a new year > follows the latest year: %s; `integration/academics/pages-structure`: fills in the form for a new year, with two dates empty |
| 2.4 | `integration/academics/years-subjects`: names a year from its two calendar years |
| 2.5 | `unit/academics/calendar`: is 3 hours before UTC in summer and 2 hours in winter; `integration/academics/calendar`: starts every day from 2024 to 2035 at the same moment as PostgreSQL; `unit/academics/status`: is active up to the last day of the semester, and completed after it; `integration/academics/classes`: warns about the end of a semester only from the next day; `unit/academics/calendar`: hebronEndDay > gives an end at midnight to the day before, also around the two clock changes |
| 2.6 | `integration/academics/years-subjects`: createAcademicYear > refuses %s (end dates) |
| 2.7 | `integration/academics/years-subjects`: createAcademicYear > refuses %s (a semester outside the year) |
| 2.8 | `integration/academics/years-subjects`: createAcademicYear > refuses %s (semester 2 too early) |
| 2.9 | `integration/academics/years-subjects`: refuses a year that shares with it %s |
| 2.10 | `integration/academics/years-subjects`: warns with each student once, and only for the semesters that change |
| 2.11 | `integration/academics/years-subjects`: warns with each student once, and only for the semesters that change; `integration/academics/leaving`: stays as it was decided when the dates of the semesters change afterwards |
| 2.12 | `integration/academics/classes`: allows several classes of one study year, without subjects, and in the middle of the year |
| 2.13 | `integration/academics/pages-structure`: says nothing about results while the year has not ended, and that there is no first-year class |
| 2.14 | `integration/academics/pages-structure`: says how many students have no result after the year has ended |
| 3.1 | `integration/academics/years-subjects`: saves the name with single spaces and one audit entry |
| 3.2 | `integration/academics/years-subjects`: createSubject > refuses an empty name: %j |
| 3.3 | `integration/academics/years-subjects`: refuses a name that exists, ignoring extra spaces, also when it was stopped or sent twice |
| 3.4 | `integration/academics/years-subjects`: gives past classes the new name |
| 3.5 | `integration/academics/years-subjects`: stops a subject and makes it available again, without a change of classes; `integration/academics/classes`: refuses a stopped or unknown subject and an unknown offering; `integration/academics/pages-classes`: offer the offerings with their classes and teachers, and no stopped subject |
| 3.6 | `integration/academics/years-subjects`: stops a subject and makes it available again, without a change of classes |
| 3.7 | `integration/academics/constraints`: refuses DELETE and TRUNCATE on $table (subjects); `integration/academics/deleting`: a %s with a row in %s: %s |
| 4.1 | `integration/academics/classes`: saves the class with all its subjects and one audit entry |
| 4.2 | `integration/academics/classes`: allows several classes of one study year, without subjects, and in the middle of the year |
| 4.3 | `integration/academics/classes`: allows several classes of one study year, without subjects, and in the middle of the year |
| 4.4 | `integration/academics/classes`: refuses an empty or taken name and an unknown year; `integration/academics/class-changes`: a class needs a name that can be read |
| 4.5 | `integration/academics/classes`: refuses an empty or taken name and an unknown year; `integration/academics/class-changes`: is refused when it is empty or taken, also by the new study year or academic year |
| 4.6 | `integration/academics/pages-classes`: are always shown with their study year and academic year; `integration/academics/pages-placement`: shows new subjects, earlier subjects and where to repeat them; `integration/academics/pages-single-subject`: shows the note about the earlier class and its academic year (8.7); `integration/academics/pages-transfer`: shows both classes with their study years, and no internal data; `integration/academics/pages-transfer`: says what happens to the grades of a subject that goes on in the new class |
| 4.7 | `integration/academics/class-changes`: needs no warning, also with subjects and students; `integration/academics/class-changes`: and a new study year are saved together |
| 4.8 | `integration/academics/class-changes`: is shown for a class that has or had a subject or a student; `integration/academics/class-changes`: is not needed for an empty class |
| 4.9 | `integration/academics/class-changes`: changes only the counted years that came from this class, with one audit entry for each student |
| 4.10 | `integration/academics/class-changes`: takes the offerings with their enrollments and assignments; `integration/academics/class-changes`: shows W1 and W8 under the name of each student, and accepts only the same ones |
| 4.11 | `integration/academics/class-changes`: is refused when an offering serves another class; `integration/academics/class-changes`: is refused when an offering has a completed enrollment through another class |
| 4.12 | `integration/academics/constraints`: refuses DELETE and TRUNCATE on $table (classes); `integration/academics/deleting`: a %s with a row in %s: %s |
| 5.1 | `integration/academics/pages-classes`: can have subjects in both semesters from the start; `e2e/academic-structure`: admin creates a year, subjects and a class with a warning, and assigns a teacher |
| 5.2 | `integration/academics/classes`: allows several classes of one study year, without subjects, and in the middle of the year |
| 5.3 | `integration/academics/classes`: shows W2, W3 and W4 together, and saves with their confirmation; `integration/academics/classes`: accepts exactly 3 subjects in each semester without a warning |
| 5.4 | `integration/academics/class-subjects`: refuses a subject of the same semester, and shows W3 for the other one |
| 5.5 | `integration/academics/class-subjects`: refuses a subject of the same semester, and shows W3 for the other one |
| 5.6 | `integration/academics/class-subjects`: uses an existing offering, also of a class of another study year |
| 5.7 | `integration/academics/pages-classes`: offer the offerings with their classes and teachers, and no stopped subject |
| 5.8 | `integration/academics/class-subjects`: uses an existing offering, also of a class of another study year |
| 5.9 | `integration/academics/transfer`: moves, ends, links and starts subjects, with one action and one audit entry; `integration/academics/single-subjects`: W1, W4, W8, W9 and W18 together, saved with the entry |
| 5.10 | `integration/academics/classes`: refuses an offering of another academic year, semester or subject |
| 5.11 | `integration/academics/class-subjects`: enrolls only the selected students, with one audit entry for the class and one for each student; `integration/academics/pages-classes`: chooses at first only the students with fewer than 3 subjects in the semester |
| 5.12 | `integration/academics/class-subjects`: ends the active enrollments, and keeps everything else |
| 5.13 | `integration/academics/class-subjects`: keeps completed enrollments after the end of the semester, with W4; `integration/academics/class-subjects`: shows W2 and W4 for the class, and W1, W8 and W9 under the name of each student |
| 5.14 | `integration/academics/class-subjects`: ends the active enrollments, and keeps everything else |
| 5.15 | `integration/academics/class-subjects`: does not touch the students of another class that gets the offering at the same time (5.15); `integration/academics/class-subjects`: ends the active enrollments, and keeps everything else |
| 5.16 | `integration/academics/class-subjects`: needs no warning without students, and keeps an offering that serves no class any more |
| 6.1 | `integration/academics/assignments`: saves the assignment with one audit entry, and allows several teachers; `integration/academics/pages-offering`: notes that there is no teacher, and fills in today as the start date |
| 6.2 | `integration/academics/assignments`: saves the assignment with one audit entry, and allows several teachers |
| 6.3 | `integration/academics/pages-offering`: notes that there is no teacher, and fills in today as the start date; `integration/academics/pages-classes`: shows the subjects of each semester with their teachers, and notes a missing one |
| 6.4 | `integration/academics/assignments`: refuses a second open assignment, also with parallel requests |
| 6.5 | `integration/academics/assignments`: refuses an account that is not a teacher, and IDs that do not exist |
| 6.6 | `integration/academics/assignments`: shows W9 for a deactivated teacher |
| 6.7 | `integration/academics/assignments`: ends it today, keeps the record, and leaves the other teachers |
| 6.8 | `integration/academics/access`: needs an open assignment. The end of it takes the access, but not the books; `e2e/permissions`: an ID in the address of another account gives nothing to a teacher or student |
| 6.9 | `integration/academics/assignments`: keeps the old assignment when the teacher comes back |
| 6.10 | `integration/academics/pages-offering`: shows open and ended assignments with their dates, and inactive teachers; `integration/academics/assignments`: a deactivation and a reactivation of the teacher change no assignment |
| 6.11 | `integration/academics/pages-offering`: shows open and ended assignments with their dates, and inactive teachers; `integration/academics/assignments`: a deactivation and a reactivation of the teacher change no assignment |
| 6.12 | `integration/academics/assignments`: a deactivation and a reactivation of the teacher change no assignment; `integration/academics/access`: needs an open assignment. The end of it takes the access, but not the books |
| 6.13 | `integration/academics/assignments`: assignTeacher > start date %s |
| 7.1 | `integration/academics/add-students`: gets a main membership and the selected subjects, with one action and one audit entry; `integration/academics/student-search`: fills in today as the start date |
| 7.2 | `integration/academics/student-search`: marks who is in the class already, and chooses the subjects whose semester has not ended; `unit/components/student-picker`: chooses the subjects whose semester has not ended |
| 7.3 | `integration/academics/add-students`: W4 once for each ended subject, not for each student; `integration/academics/add-students`: W4 looks at today, also with an earlier start date |
| 7.4 | `integration/academics/add-students`: can start in year 4 without earlier years, and without a subject |
| 7.5 | `integration/academics/add-students`: can start in year 4 without earlier years, and without a subject; `unit/academics/plan-main`: starts in year 4 without earlier years |
| 7.6 | `integration/academics/add-students`: records the transfer in the same change, with one entry; `integration/academics/pages-results`: gives the form for new students the class whose results come first (W10) |
| 7.7 | `integration/academics/add-students`: records the transfer in the same change, with one entry; `integration/academics/parallel`: gets one main membership in each of 20 rounds, and the other admin sees W10 |
| 7.8 | `integration/academics/add-students`: are added together. The refused ones are named with their reason (7.12) |
| 7.9 | `integration/academics/add-students`: are added together. The refused ones are named with their reason (7.12) |
| 7.10 | `integration/academics/add-students`: W9 for an account that is not active, and W11 for year 3 |
| 7.11 | `integration/academics/add-students`: are added together. The refused ones are named with their reason (7.12) |
| 7.12 | `integration/academics/add-students`: are added together. The refused ones are named with their reason (7.12) |
| 7.13 | `integration/academics/add-students`: who left the class gets a new membership, and the old one stays (7.13) |
| 7.14 | `integration/academics/add-students`: keeps the subjects of a subject-only membership in the same class (7.14) |
| 7.15 | `integration/academics/add-students`: a deactivation and a reactivation of the student change no membership and no subject (7.15); `integration/academics/pages-classes`: can be searched by name, and an empty class says so |
| 7.16 | `integration/academics/add-students`: %s, recorded on October 1: %s; `integration/academics/add-students`: can be today before the academic year starts |
| 7.17 | `integration/academics/add-students`: uses a start date before the end of semester 1 as the transfer date (7.17); `integration/academics/add-students`: are added together. The refused ones are named with their reason (7.12) |
| 7.18 | `integration/academics/add-students`: for each student who left the other class after the start date, with the days; `unit/academics/overlap`: also with a class that began and ended later, and with several; `integration/academics/undo`: W10 and W11: the class of year 3 closes the one that was opened since; `integration/academics/year-results`: W10 and W55: closes the newer class, and takes a shared subject along; `integration/academics/placement`: W10: closes an open class that is older, and W55 for the same days |
| 8.1 | `integration/academics/single-subjects`: works in several classes of any study year, beside a main membership (8.1, 8.4) |
| 8.2 | `integration/academics/single-subjects`: no class, and a class that the subject does not serve (8.2) |
| 8.3 | `integration/academics/single-subjects`: gives a student without a class a subject-only membership, with one action and one audit entry |
| 8.4 | `integration/academics/single-subjects`: works in several classes of any study year, beside a main membership (8.1, 8.4) |
| 8.5 | `integration/academics/single-subjects`: an offering that the student has, active or completed, in any class (8.5) |
| 8.6 | `integration/academics/single-subjects`: W1, W4, W8, W9 and W18 together, saved with the entry |
| 8.7 | `integration/academics/pages-single-subject`: shows the note about the earlier class and its academic year (8.7) |
| 8.8 | `integration/academics/single-subjects`: W1, W4, W8, W9 and W18 together, saved with the entry |
| 8.9 | `integration/academics/single-subjects`: W1, W4, W8, W9 and W18 together, saved with the entry |
| 8.10 | `integration/academics/single-endings`: ends the membership in the same action, and its undo opens both; `integration/academics/single-endings`: does not end it while a completed subject is left; `integration/academics/single-endings`: ends it also with a year result, so a withdrawn result does not open it without a subject |
| 8.11 | `integration/academics/year-results`: single subjects: only when all of them are completed, and then without W13; `integration/academics/pages-student-record`: explains the result of single subjects, but not beside a main class (8.11); `integration/academics/for-grades`: is saved while subjects are active. By admin it is refused; `integration/grades/automatic-results`: is recorded before the end of the semester, changes and is withdrawn with the grade; `integration/grades/automatic-results`: the result of single subjects (10.11) > of admin is never touched |
| 9.1 | `unit/academics/status`: has the real count and the subjects of this semester; `unit/academics/plan-main`: W1 with the real count of the semester, over all classes |
| 9.2 | `unit/academics/status`: more than 3 subjects (W1) > is shown for each semester; `unit/academics/plan-main`: W1 with the real count of the semester, over all classes; `unit/academics/status`: is not shown when the count stays the same or falls |
| 9.3 | `integration/academics/add-students`: W1 and W8 from subjects with other classes; `integration/academics/class-subjects`: shows W2 and W4 for the class, and W1, W8 and W9 under the name of each student; `integration/academics/class-changes`: shows W1 and W8 under the name of each student, and accepts only the same ones; `integration/academics/transfer`: W1 only when the count rises, and W8 for what is left after the transfer; `integration/academics/placement`: W1, W4, W8 and W18 for the chosen subjects; `integration/academics/undo`: W1, W8 and W9 when the student has other subjects by now; `integration/academics/single-endings`: undoEnrollment > warns with W1, W8 and W9; `integration/academics/single-subjects`: shows W1 only when the count of a semester rises |
| 9.4 | `integration/academics/parallel`: the limit of 3 holds for 8 requests at once, also when admin confirms the number 4 (9.4) |
| 9.5 | `integration/academics/single-subjects`: saves both changes, without W1 for one of 3 subjects; `integration/academics/single-subjects`: saves nothing when one of the two is not possible |
| 10.1 | `integration/academics/constraints`: values > refuses %s (study year 0 and 5); `integration/schema`: has exactly the designed tables and columns |
| 10.2 | `unit/academics/counted-year`: takes the year of the first completed enrollment, and lists all of them in order; `integration/academics/single-subjects`: takes the year of the first time for a repeat, and of the class for a subject left out |
| 10.3 | `unit/academics/counted-year`: is the year where the subject was left out (10.3); `integration/academics/single-subjects`: takes the year of the first time for a repeat, and of the class for a subject left out |
| 10.4 | `unit/academics/counted-year`: is the year of the class for a main membership (10.4) |
| 10.5 | `unit/academics/counted-year`: must be chosen by admin for another single subject (10.5); `integration/academics/single-subjects`: no counted year without a rule (10.5); `integration/academics/pages-single-subject`: has no counted year when no rule gives one, and the year of the rule for a repeat |
| 10.6 | `integration/academics/single-subjects`: warns with W18, and the year of the class gets its source back; `integration/academics/single-subjects`: gives no warning where admin had to choose the year |
| 10.7 | `unit/academics/counted-year`: takes the year of the first completed enrollment, and lists all of them in order; `integration/academics/pages-student-record`: has every membership with its history, the newest first |
| 10.8 | `unit/academics/counted-year`: are the subjects of a main class without a counting enrollment; `unit/academics/counted-year`: contain a subject again when its enrollment ended early |
| 10.9 | `unit/academics/counted-year`: do not contain a subject that was removed from the class; `unit/academics/counted-year`: do not contain a subject that was added after the result, also on the same day; `unit/academics/counted-year`: do not come from a class that the student left, a mistake or single subjects |
| 10.10 | `unit/academics/counted-year`: are listed once, from the first class |
| 10.11 | `integration/academics/pages-student-record`: shows it with the left-out subjects and no full ID number |
| 11.1 | `integration/academics/leaving`: %s ends the membership and its subjects with one action and one audit entry; `integration/academics/single-endings`: %s: the membership and its other subjects stay (11.8); `unit/components/membership-actions`: offers leaving, removal, transfer and mistake while it is open; `unit/components/enrollment-actions`: the actions of one subject > shows only what is possible |
| 11.2 | `integration/academics/leaving`: needs a reason and a possible date; `integration/academics/single-endings`: needs a reason, a possible date and an enrollment that has not ended |
| 11.3 | `unit/components/membership-actions`: fills in today, lists the subjects that stay, and needs a reason |
| 11.4 | `integration/academics/leaving`: needs a reason and a possible date; `integration/academics/single-endings`: needs a reason, a possible date and an enrollment that has not ended |
| 11.5 | `integration/academics/leaving`: %s ends the membership and its subjects with one action and one audit entry |
| 11.6 | `integration/academics/leaving`: recorded late for %s: semester 1 %s, semester 2 ends; `integration/academics/leaving`: on the last day of a semester, recorded on that day, leaves it completed at once; `integration/academics/leaving`: stays as it was decided when the dates of the semesters change afterwards |
| 11.7 | `integration/academics/leaving`: leaves the subjects with other classes alone (11.7), and those that had ended before; `unit/components/membership-actions`: fills in today, lists the subjects that stay, and needs a reason |
| 11.8 | `integration/academics/single-endings`: %s: the membership and its other subjects stay (11.8) |
| 11.9 | `integration/academics/constraints`: refuses DELETE and TRUNCATE on $table (class_memberships, enrollments) |
| 11.10 | `integration/academics/pages-student-record`: has every membership with its history, the newest first |
| 11.11 | `integration/academics/permission-matrix`: a student sees no other person, no reason and no class that was a mistake (11.11, 12.10, 19.14); `integration/academics/permission-matrix`: a teacher sees only the name, the class and the recitation in use (19.3 to 19.5); `integration/academics/views`: sees the class that was left with its subjects, but no action, reason or person |
| 11.12 | `unit/components/membership-actions`: fills in today, lists the subjects that stay, and needs a reason; `unit/components/enrollment-actions`: undoes the action that was shown, only after the confirmation; `integration/academics/permission-matrix`: pages > /%s (opening changes nothing) |
| 12.1 | `integration/academics/undo`: of a leaving recorded on %s for %s; `integration/academics/undo`: of a transfer recorded on %s for %s, with the year of the moved subject (example B); `unit/academics/plan-undo`: gives back everything, and ends what the transfer started, completed subjects too; `unit/academics/plan-undo`: is the last action only: what ended before stays ended |
| 12.2 | `integration/academics/single-endings`: gives the same enrollment back, with an audit entry about both actions |
| 12.3 | `integration/academics/undo`: W1, W8 and W9 when the student has other subjects by now; `integration/academics/undo`: W10 and W11: the class of year 3 closes the one that was opened since; `unit/academics/plan-undo`: W11 for a class of year 3 that is open again, which does not count as an earlier one; `integration/academics/single-endings`: undoEnrollment > warns with W1, W8 and W9 |
| 12.4 | `integration/academics/undo`: when the student was added to the class again (7.8); `integration/academics/undo`: when the student takes the same offering with another class now (8.5); `integration/academics/single-endings`: refuses a subject that the student takes with another class now (12.4) |
| 12.5 | `integration/academics/undo`: after the leaving was recorded: it stays ended, and the answer names it; `integration/academics/single-endings`: refuses a subject that the class does not have any more, and accepts it when it is back (12.5); `unit/components/membership-actions`: names the subjects that are gone after the undo, and offers "mistake" for the other class |
| 12.6 | `integration/academics/undo`: of a leaving recorded on %s for %s; `integration/academics/single-endings`: gives the same enrollment back, with an audit entry about both actions |
| 12.7 | `integration/academics/undo`: a mark on a class that was left gives back "left", and a second undo opens it; `unit/components/membership-actions`: offers undo and mistake after it ended, and only undo for a mistake |
| 12.8 | `integration/academics/leaving`: ends all subjects of the class, completed ones too, with one audit entry |
| 12.9 | `integration/academics/leaving`: warns when the student has attendance, exams or grades there (W16); `integration/lectures/records`: warns for a recorded status, and saves the warning in the audit entry; `integration/exam-taking/hooks`: warns with W16 when the student has an attempt through this membership; `integration/grades/recitations`: W16: a class with a semester recitation or an entered grade cannot be a mistake without a warning |
| 12.10 | `integration/academics/access`: none for a mistake, and as before after the undo; `integration/academics/permission-matrix`: a student sees no other person, no reason and no class that was a mistake (11.11, 12.10, 19.14); `e2e/academic-pages`: a student sees the own classes and subjects with their labels, and nothing about others |
| 12.11 | `integration/academics/pages-student-record`: has every membership with its history, the newest first |
| 12.12 | `unit/academics/counted-year`: ignores a class that was marked as a mistake (12.12); `unit/academics/counted-year`: is not made by a subject that ended early, or by a mistake; `integration/academics/placement`: looks only at the latest main class, and never at a mistake or at single subjects; `unit/academics/status`: shows no label for a class of a mistake, or of somebody else |
| 13.1 | `integration/academics/transfer`: moves, ends, links and starts subjects, with one action and one audit entry |
| 13.2 | `integration/academics/transfer`: W9, W11 and W12, saved with the entry |
| 13.3 | `integration/academics/transfer`: moves, ends, links and starts subjects, with one action and one audit entry |
| 13.4 | `integration/academics/transfer`: moves, ends, links and starts subjects, with one action and one audit entry |
| 13.5 | `integration/academics/transfer`: moves, ends, links and starts subjects, with one action and one audit entry |
| 13.6 | `integration/academics/pages-transfer`: shows what stays, moves, ends and is new, for the chosen date; `e2e/class-students`: admin transfers a student, undoes it, and marks the other class as added by mistake |
| 13.7 | `integration/academics/transfer`: is judged on %s when it is recorded in February, and can be undone; `unit/academics/plan-main`: is judged on the transfer date %s, not on the day when it is recorded |
| 13.8 | `integration/academics/pages-transfer`: shows what stays, moves, ends and is new, for the chosen date; `integration/academics/pages-transfer`: shows both classes with their study years, and no internal data |
| 13.9 | `integration/academics/transfer`: W1 only when the count rises, and W8 for what is left after the transfer; `integration/academics/transfer`: W9, W11 and W12, saved with the entry |
| 13.10 | `integration/academics/transfer`: refuses, and saves nothing > without its audit entry |
| 13.11 | `integration/academics/transfer`: refuses, and saves nothing > a date %s; `integration/academics/transfer`: an earlier date before the academic year of the new class, but not today |
| 14.1 | `integration/academics/year-results`: %s: one action, one audit entry, and nothing else changes (PASSED and STAYED) |
| 14.2 | `integration/academics/year-results`: %s: one action, one audit entry, and nothing else changes (only the result changes; grades are a part of spec 8) |
| 14.3 | `integration/academics/year-results`: %s: one action, one audit entry, and nothing else changes (PASSED); `integration/grades/lists`: of the main class: W53 with every subject of that year, W54 without a failed subject |
| 14.4 | `integration/academics/year-results`: %s: one action, one audit entry, and nothing else changes (STAYED) |
| 14.5 | `integration/academics/year-results`: W13 until the last day of semester 2. Then the active subjects are completed |
| 14.6 | `integration/academics/year-results`: W13 until the last day of semester 2. Then the active subjects are completed |
| 14.7 | `integration/academics/year-results`: W14: a student who left gets the label, and keeps the end date, the reason and the ended subjects |
| 14.8 | `integration/academics/year-results`: W14: a student who left gets the label, and keeps the end date, the reason and the ended subjects |
| 14.9 | `integration/academics/year-results`: several students: one warning each, and one action and audit entry each; `integration/academics/pages-results`: records one result for several students, changes it and withdraws it |
| 14.10 | `integration/academics/pages-results`: lists who can get a result, with the subjects left out beside the name |
| 14.11 | `integration/academics/year-results`: changes a result without moving its date. W17 when there is a later class, which stays; `integration/academics/year-results`: single subjects: only when all of them are completed, and then without W13 |
| 14.12 | `integration/academics/year-results`: opens the membership again, with its active subjects; `integration/academics/year-results`: a student who left before is "left" again, and a newer class stays |
| 14.13 | `integration/academics/year-results`: changes a result without moving its date. W17 when there is a later class, which stays; `integration/academics/for-grades`: changes with a later main class. The result of a main class stops with W17 |
| 14.14 | `integration/academics/year-results`: W10 and W55: closes the newer class, and takes a shared subject along |
| 15.1 | `integration/academics/placement`: looks only at the latest main class, and never at a mistake or at single subjects; `integration/academics/pages-waiting`: shows the old class, the result, the left-out subjects and all reasons |
| 15.2 | `integration/academics/placement`: has each reason of 15.2, also several at once; `integration/academics/pages-waiting`: shows the old class, the result, the left-out subjects and all reasons; `integration/grades/automatic-moves`: everybody on the waiting list who passed has a reason for the page |
| 15.3 | `integration/academics/classes`: sets it, changes it and takes it away, with an audit entry each time; `integration/academics/classes`: refuses a class that does not fit; `integration/academics/pages-classes`: offers as next class only the classes of the next study year in a later year |
| 15.4 | `integration/academics/pages-placement`: shows the fitting classes first, with the next class chosen only for a passed student; `e2e/year-change`: admin records results, sets the next class and places the students in the new year |
| 15.5 | `integration/academics/pages-placement`: shows the fitting classes first, with the next class chosen only for a passed student; `e2e/year-change`: admin records results, sets the next class and places the students in the new year |
| 15.6 | `integration/academics/placement`: W15: a class that does not follow from the result |
| 15.7 | `integration/academics/pages-placement`: shows new subjects, earlier subjects and where to repeat them; `integration/academics/placement`: repeats a subject with another class beside the new subjects (15.7) |
| 15.8 | `integration/academics/placement`: W1, W4, W8 and W18 for the chosen subjects; `integration/academics/placement`: W9 for a deactivated student, and W11 without the year 3 recitation |
| 15.9 | `integration/academics/placement`: an error in one single subject saves nothing; `integration/academics/placement`: saves nothing without its audit entry |
| 15.10 | `integration/academics/placement`: the same study year again with all, some and none of the subjects. What was completed is never left out |
| 15.11 | `integration/academics/placement`: the same study year again with all, some and none of the subjects. What was completed is never left out; `unit/academics/counted-year`: do not contain a subject that the student took with any other class (15.11) |
| 15.12 | `integration/academics/placement`: gives each student all subjects. Someone who took one of them before is refused, and named; `integration/academics/placement`: repeating a year is a decision for each student. A subject that ended early was not taken; `integration/academics/pages-waiting`: places several students, and names those who must be placed alone |
| 15.13 | `integration/academics/pages-placement`: the placement page > says so when no class fits |
| 15.14 | `integration/academics/pages-waiting`: shows deactivated students only when admin asks |
| 16.1 | `unit/components/recitation-form`: starts without a result and with today, and sends nothing without a result |
| 16.2 | `unit/components/recitation-form`: starts without a result and with today, and sends nothing without a result; `integration/academics/recitations`: needs a result and a date that is not in the future |
| 16.3 | `integration/academics/recitations`: needs a result and a date that is not in the future |
| 16.4 | `integration/academics/recitations`: admin records for any student, also an old date |
| 16.5 | `integration/academics/recitations`: a teacher records only for the own students, and gets the same answer for all others; `integration/academics/permission-matrix`: recordRecitationAction as a teacher: only for the own students of today (16.5, 16.6) |
| 16.6 | `integration/academics/recitations`: a teacher records only for the own students, and gets the same answer for all others; `integration/academics/permission-matrix`: recordRecitationAction as a teacher: only for the own students of today (16.5, 16.6) |
| 16.7 | `integration/academics/recitations`: saves the same entry once, one after the other and at the same time; `integration/academics/recitations`: a teacher can record again after لم يجتز, but not after اجتاز. Admin can |
| 16.8 | `integration/academics/state`: the year 3 recitation in use > %s; `integration/academics/recitations`: the latest session is in use, then the latest entry, and W11 follows it. No membership changes |
| 16.9 | `integration/academics/recitations`: a teacher can record again after لم يجتز, but not after اجتاز. Admin can |
| 16.10 | `integration/academics/recitations`: refuse a teacher, also for the own entry, and an automatic change |
| 16.11 | `integration/academics/recitations`: keep the old values, who changed them and when; `integration/academics/pages-student-record`: shows every entry with who entered it, the old values and the cancelled ones |
| 16.12 | `unit/academics/status`: is needed only for the first main membership in study year 3; `unit/academics/status`: is not needed after a main membership in study year 3 or 4, also one that ended |
| 16.13 | `integration/academics/add-students`: W9 for an account that is not active, and W11 for year 3; `integration/academics/transfer`: W9, W11 and W12, saved with the entry; `integration/academics/placement`: W9 for a deactivated student, and W11 without the year 3 recitation; `integration/academics/undo`: W10 and W11: the class of year 3 closes the one that was opened since; `integration/academics/year-results`: W9 and W11, and an open membership in the same class |
| 16.14 | `unit/academics/status`: does not count a mistake, single subjects or the membership that is opened again; `unit/academics/status`: is needed only for the first main membership in study year 3 |
| 16.15 | `integration/academics/recitations`: the latest session is in use, then the latest entry, and W11 follows it. No membership changes |
| 16.16 | `unit/grades/recitation-scan`: only the files of the semester recitation know it |
| 17.1 | `unit/academics/status`: the status of a membership (17.1) > %s; `unit/i18n/messages`: has every reason for waiting, and every label of a class |
| 17.2 | `unit/academics/status`: shows the label of the open membership, or else of the latest one (17.2); `integration/academics/views`: sees every class once with one label, the newest year first; `integration/academics/pages-classes`: are 20 per page in Arabic order, with label, type, subjects and every membership |
| 17.3 | `integration/academics/placement`: example A: repeats a year, and takes a left-out subject two years later; `integration/academics/views`: sees every class once with one label, the newest year first |
| 17.4 | `integration/academics/views`: sees every class once with one label, the newest year first |
| 17.5 | `unit/components/warning-dialog`: the badge > always has text; `integration/academics/pages-student`: list the own classes, the newest year first, each with one label |
| 18.1 | `integration/academics/pages-structure`: the dashboard links to the pages of the academic structure and the lectures (18.1); `integration/academics/pages-waiting`: has its number on the dashboard, without deactivated students (18.1); `integration/academics/permission-matrix`: pages > are all in the table |
| 18.2 | `integration/academics/pages-classes`: the year that the list shows first > is %s; `integration/academics/pages-classes`: are 20 per page, of the chosen year and study year |
| 18.3 | `integration/academics/pages-classes`: shows the subjects of each semester with their teachers, and notes a missing one; `integration/academics/pages-classes`: are 20 per page in Arabic order, with label, type, subjects and every membership |
| 18.4 | `integration/academics/pages-offering`: shows open and ended assignments with their dates, and inactive teachers; `integration/academics/pages-offering`: lists the students with their class, 20 per page, ended enrollments after the others (grades 13.4) |
| 18.5 | `integration/academics/pages-student-record`: has every membership with its history, the newest first; `integration/academics/pages-student-record`: shows it with the left-out subjects and no full ID number; `integration/academics/pages-student-record`: shows every entry with who entered it, the old values and the cancelled ones |
| 18.6 | `unit/components/account-list`: links only a student to the academic record |
| 18.7 | `integration/academics/pages-classes`: are 20 per page, of the chosen year and study year; `integration/academics/pages-classes`: are 20 per page in Arabic order, with label, type, subjects and every membership; `integration/academics/pages-classes`: can be searched by name, and an empty class says so; `integration/academics/pages-offering`: lists the students with their class, 20 per page, ended enrollments after the others (grades 13.4); `integration/academics/pages-waiting`: the waiting list > has 20 students on a page |
| 18.8 | `integration/academics/student-search`: the student search > finds by %s; `integration/academics/student-search`: returns no phone number, and the end of the ID number only for equal names |
| 18.9 | `e2e/accessibility`: a class with long names and a long list, and its dialogs; the other academic pages of admin with long names and long lists; the academic pages of a teacher and a student with long names and long lists; `e2e/academic-pages`: a teacher sees the own offering and its students, and nothing else; `e2e/academic-pages`: a student sees the own classes and subjects with their labels, and nothing about others |
| 18.10 | `integration/academics/pages-classes`: can be searched by name, and an empty class says so; `integration/empty-academy`: every page without data, and the next step of a new academy; `e2e/first-day` |
| 18.11 | `integration/academics/pages-classes`: the page of a class > shows "not found" for %s; `integration/academics/pages-offering`: the page of an offering > shows "not found" for %s; `integration/academics/pages-student-record`: the academic record > shows "not found" for %s; `e2e/academic-pages`: admin gets "page not found" for records that do not exist |
| 19.1 | `integration/academics/views`: sees the offerings with an open assignment, the latest year first, with the number of students |
| 19.2 | `e2e/academic-pages`: a teacher sees the own offering and its students, and nothing else |
| 19.3 | `integration/academics/views`: sees the students whose enrollment did not end early, and only their name and class; `integration/academics/views`: searches by name, but never by phone number, and filters by class; `integration/academics/views`: teacher > has 20 students per page |
| 19.4 | `integration/academics/views`: sees only the recitation in use of a student of the offering; `integration/academics/pages-teacher`: shows the result in use, and no form after a pass |
| 19.5 | `integration/academics/permission-matrix`: a teacher sees only the name, the class and the recitation in use (19.3 to 19.5); `integration/academics/views`: sees the students whose enrollment did not end early, and only their name and class |
| 19.6 | `integration/academics/views`: sees every class once with one label, the newest year first; `integration/academics/pages-student`: list the own classes, the newest year first, each with one label |
| 19.7 | `integration/academics/views`: sees the class that was left with its subjects, but no action, reason or person; `integration/academics/pages-student`: show the subjects of one own class, and nothing for another ID |
| 19.8 | `integration/academics/views`: sees the current subjects by semester, and no class that was left or has a result; `integration/academics/pages-student`: are by semester, with the class, a repeat, the subjects left out and the recitation |
| 19.9 | `integration/academics/views`: sees repeats with their year, subjects left out and the recitation in use; `integration/academics/pages-student`: are by semester, with the class, a repeat, the subjects left out and the recitation |
| 19.10 | `integration/academics/views`: sees repeats with their year, subjects left out and the recitation in use; `integration/academics/pages-student`: are by semester, with the class, a repeat, the subjects left out and the recitation |
| 19.11 | `integration/academics/views`: sees repeats with their year, subjects left out and the recitation in use; `integration/academics/pages-student`: are by semester, with the class, a repeat, the subjects left out and the recitation |
| 19.12 | `integration/academics/pages-student`: the current subjects of a student > say so when there is none |
| 19.13 | `integration/academics/pages-student`: say so when there is no class yet |
| 19.14 | `integration/academics/permission-matrix`: a student sees no other person, no reason and no class that was a mistake (11.11, 12.10, 19.14) |
| 20.1 | `integration/academics/permission-matrix`: Server Actions > %s (every action); `integration/academics/authorize`: $role where $allowed may change data |
| 20.2 | `integration/academics/permission-matrix`: Server Actions > %s (every action); `integration/academics/authorize`: $role where $allowed may change data |
| 20.3 | `integration/academics/authorize`: redirects a visitor without a session to the login page; `integration/academics/permission-matrix`: pages > /%s (every page and role) |
| 20.4 | `integration/academics/permission-matrix`: pages > /%s (every page and role); `e2e/permissions`: every page of the site has a row in the table |
| 20.5 | `integration/academics/permission-matrix`: pages > /%s with other IDs; `integration/academics/pages-teacher`: give the same answer for a wrong ID, another offering and a student who is not in this one; `integration/academics/pages-student`: show the subjects of one own class, and nothing for another ID |
| 20.6 | `integration/academics/permission-matrix`: pages > /%s with other IDs; `integration/academics/pages-teacher`: give the same answer for a wrong ID, another offering and a student who is not in this one; `integration/academics/pages-student`: show the subjects of one own class, and nothing for another ID |
| 20.7 | `integration/academics/permission-matrix`: pages > /%s with other IDs; `integration/academics/views`: gets the same answer for a wrong ID, a forbidden one and a text that is no ID |
| 20.8 | `integration/academics/permission-matrix`: Server Actions > %s (every action); `integration/academics/views`: sees only the recitation in use of a student of the offering |
| 20.9 | `integration/academics/parallel`: is added once when the same request comes 5 times; `integration/academics/undo`: for the same undo save it once; `integration/academics/undo`: for the undo of a mark never undo the leaving below it, also from an old page |
| 20.10 | `integration/academics/change`: answers that the data has changed when a unique index refuses the change; `integration/academics/class-subjects`: answers that the data has changed for a removed subject or a wrong ID; `integration/academics/pages-student-record`: is refused when the action is not the one that the page showed |
| 20.11 | `integration/academics/constraints`: saves only one row when parallel inserts forget the lock; `integration/academics/parallel`: gets one main membership in each of 20 rounds, and the other admin sees W10; `integration/academics/assignments`: refuses a second open assignment, also with parallel requests |
| 20.12 | `integration/academics/authorize`: gives a context that saves nothing when the sessions end while the change waits; `integration/academics/authorize`: gives a context that still works after a newer login |
| 20.13 | `integration/academics/years-subjects`: saves nothing when another admin has changed the dates since the page was opened; saves nothing when another admin has changed the same value since the page was opened; `integration/academics/class-changes`: saves nothing when another admin has changed the class since the page was opened; `integration/academics/classes`: does not bring an old value back from an old page (20.13); `integration/academics/year-results`: does not replace a result that another admin recorded, for none of the students; `integration/academics/recitations`: an old page does not bring an old value back |
| 21.1 | `integration/audit-log`: knows every audit action of academic-structure; `integration/academics/add-students`: gets a main membership and the selected subjects, with one action and one audit entry; `integration/academics/undo`: of a leaving recorded on %s for %s; `integration/academics/recitations`: keep the old values, who changed them and when |
| 21.2 | `integration/academics/add-students`: gets a main membership and the selected subjects, with one action and one audit entry; `integration/academics/transfer`: moves, ends, links and starts subjects, with one action and one audit entry; `integration/academics/single-subjects`: W1, W4, W8, W9 and W18 together, saved with the entry |
| 21.3 | `integration/academics/class-subjects`: enrolls only the selected students, with one audit entry for the class and one for each student; `integration/academics/year-results`: several students: one warning each, and one action and audit entry each; `integration/academics/class-changes`: takes the offerings with their enrollments and assignments |
| 21.4 | `integration/academics/change`: leaves nothing saved when an entry fails; `integration/academics/add-students`: when the same request comes twice, or without its audit entry |
| 21.5 | `integration/academics/change`: hides 7 or more digits in the reason: %s; `integration/academics/change`: hides them in every other text, at any depth, but not in IDs; `integration/academics/permission-matrix`: no phone or ID number is in the audit log or in the log of the server, which has no other error |
| 21.6 | `integration/academics/automatic`: records the result with W13 and places the student, today and marked in the audit entries; `integration/academics/change`: marks an automatic change, which has no user |
| 21.7 | `integration/academics/access`: current, also when the semester of a subject has ended; `integration/academics/access`: finished with a result, whatever it is; `integration/academics/access`: left, with the last day, and also with a later result; `integration/academics/access`: none for a mistake, and as before after the undo |
| 21.8 | `integration/academics/access`: keeps a removed subject, also one that the student did not take |
| 21.9 | `integration/academics/state`: gives every field: several classes, a result, a mistake and a moved enrollment; `integration/academics/transfer`: moves, ends, links and starts subjects, with one action and one audit entry |
| 21.10 | `integration/academics/automatic`: records the result with W13 and places the student, today and marked in the audit entries; `integration/academics/for-grades`: is saved while subjects are active. By admin it is refused; `integration/academics/placement`: saves one action and one audit entry. The old class stays as it was |
| 21.11 | `integration/academics/automatic`: stops for %s, and the student keeps the result and waits; `integration/grades/pages-lists`: shows the warnings that stopped a move, and "try again" moves the student once they are gone (10.3, 10.4) |
| 21.12 | `integration/academics/leaving`: warns when the student has attendance, exams or grades there (W16); `integration/lectures/records`: does not warn without a status, for one that was cleared, or for one of another student; `integration/exam-taking/hooks`: warns with W16 when the student has an attempt through this membership; `integration/grades/recitations`: W16: a class with a semester recitation or an entered grade cannot be a mistake without a warning |
| 21.13 | `integration/academics/automatic`: records the result with W13 and places the student, today and marked in the audit entries; `integration/academics/change`: marks an automatic change, which has no user |
| 22.1 | `integration/academics/deleting`: a %s, with its button and one audit entry that has its name; a %s with a row in %s: %s; every foreign key to one of the three tables is tested here |
| 22.2 | `integration/academics/deleting`: a %s, with its button and one audit entry that has its name; also a subject that is stopped, and a class that has a next class; a %s with a row in %s: %s |
| 22.3 | `integration/academics/deleting`: a %s, with its button and one audit entry that has its name; a %s with a row in %s: %s |
| 22.4 | `integration/academics/deleting`: a %s with a row in %s: %s; `unit/components/subject-list`: deletes only an empty subject, after a dialog that names it; `e2e/academic-structure`: admin deletes an empty class, subject and year, and has no button for anything else |
| 22.5 | `unit/components/subject-list`: deletes only an empty subject, after a dialog that names it; `e2e/academic-structure`: admin deletes an empty class, subject and year, and has no button for anything else |
| 22.6 | `integration/academics/deleting`: a student is added and the class is deleted: one of the two is saved; a preview is saved without a lock: the deletion waits for it, and then deletes nothing; an upload waits for the deletion, and is not saved |
| 22.7 | `integration/academics/deleting`: after a new name of a class or subject, or other dates of a year |
| 22.8 | `integration/academics/deleting`: a %s with a row in %s: %s; a table of a later spec is protected without a change of the trigger, also with two columns and a cascade; `integration/academics/constraints`: refuses DELETE and TRUNCATE on $table; `integration/operations/rights`: are exactly the designed ones for the app; the app deletes a year, class and subject that nothing belongs to, and no other one |
| 22.9 | `integration/academics/deleting`: a %s, with its button and one audit entry that has its name; nothing is deleted when the audit entry of a %s fails |
| 22.10 | `integration/academics/deleting`: deletes it, and shows the list; `e2e/academic-structure`: admin deletes an empty class, subject and year, and has no button for anything else |
