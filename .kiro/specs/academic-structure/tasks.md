# Implementation Plan

## Overview

This plan builds `academic-structure` from [requirements.md](requirements.md) and [design.md](design.md) in small ordered tasks. Each task ends with a working project that can be committed. "§6" is a section of the design.

**Before task 1:** `foundation-auth` is finished. This plan needs its account list (task 28), deactivation (32), development seed (36) and Playwright setup (38).

**How each task runs**

1. Do one task, run its tests, show the real output, tick it off here, then stop. A subagent does one phase, one task after the other.
2. A task is done only when `npm run check` passes. From phase 15 on, the end-to-end tests must pass too.
3. One local commit per finished task, named "Spec 2, task N: …". Nothing is pushed.
4. If the design or a requirement is wrong, correct it first and say so. Never weaken a test.
5. New Arabic texts are shown to the project owner for review. All texts are in `src/lib/i18n/messages/ar.ts`. No other file in `src/` may contain Arabic, also not in comments.

**The prototype** was deleted with task 58; Git keeps it. "Prototype:" in a task below names the files that the task started from.

**Tests**

- Integration tests run on a real PostgreSQL database whose name starts with `alakademia_test`. Never `alakademia_dev`, and never a mocked database.
- The date comes from `clock` in the context. Tests pass their own clock (§14).
- "Standard tests" of an operation means: success; each error; each warning without a confirmation (nothing saved), with the right one, and with an old one; the exact audit entries; nothing saved when the audit entry fails; teachers, students and visitors refused through the Server Action; the same request sent twice.
- Tests of pages with other people's data use `tests/integration/setup/no-secrets.ts`.

**Skills:** `supabase-postgres-best-practices` for tasks 1 and 2; `permission-review` for Server Actions and queries; `ui-ux-pro-max` before and `arabic-rtl-review` after each page or component. The project rules win over the suggestions of a skill, for example no new library, font or color.

**Marks:** 👤 **YOU** is a step for the project owner. All other tasks are for the coding agent. No task needs an account, a payment or a secret.

## Tasks

### Phase 1: Database and shared base

**Model:** Opus. **Design:** §2, §5, §6, §12, §13.

- [x] 1. Add the tables of the academic structure
  - Copy the schema of §2.1 and create the migration. Also write the exception for calendar days in `database.md`. If Prisma asks to reset `alakademia_dev`, stop and ask.
  - Prototype: `prisma/schema.prisma`, `prisma/migrations/20270101000000_academic_structure/`. In both, `result_on` becomes `result_at`
  - Files: `prisma/schema.prisma`, `prisma/migrations/<timestamp>_academic_structure/migration.sql`, `.kiro/steering/database.md`, `tests/integration/schema.test.ts`
  - Tests: the catalog has exactly the designed tables, columns, indexes, foreign keys and enums; every moment is `timestamptz(3)`, and only the calendar days are `date`; `prisma migrate status` is up to date on `alakademia_dev`; the old tests still pass
  - Still open: the check of `prisma migrate status` on `alakademia_dev`. The project manager applies the migrations there after the merge. The builder checked it only on an own test database
  - _Requirements: 2.2, 5.8, 5.9, 6.2, 10.1, 14.2, 16.16, 21.9_

- [x] 2. Add the constraints, triggers and Arabic sorting
  - Copy the SQL of §2.3 into its own migration. From `world.ts` take only the helpers that create rows; the others need `change.ts` and follow in task 5.
  - Prototype: `prisma/migrations/20270101000100_academic_structure_rules/`, `tests/constraints.test.ts`, `tests/world.ts`
  - Files: `prisma/migrations/<timestamp>_academic_structure_rules/migration.sql`, `tests/integration/academics/world.ts`, `tests/integration/academics/constraints.test.ts`
  - Tests: each constraint and partial unique index refuses bad data; parallel inserts without the lock save only one row; DELETE and TRUNCATE fail on all 12 tables, UPDATE on the 3 unchangeable ones; a user with history cannot be deleted; أحمد and إبراهيم are sorted correctly; `prisma migrate diff` finds no difference
  - _Requirements: 2.6, 2.7, 2.8, 2.9, 3.3, 3.7, 4.5, 4.12, 5.4, 6.4, 7.8, 8.5, 11.9, 20.11_

- [x] 3. Add calendar days and the warning logic
  - Prototype: `src/lib/academics/calendar.ts`, `src/lib/academics/warnings.ts`, the first test of `tests/scenarios.test.ts`
  - Files: `src/lib/academics/calendar.ts`, `src/lib/academics/warnings.ts`, `tests/unit/academics/calendar.test.ts`, `tests/unit/academics/warnings.test.ts`, `tests/integration/academics/calendar.test.ts`
  - Tests: the day in Hebron just before and after midnight, in summer, in winter and when the clock changes; `startOfDay` is equal to PostgreSQL for all days from 2024 to 2035; the same warnings are accepted, other numbers or names are not; a student taken out; warnings that are gone; an automatic change goes on only with W13
  - _Requirements: 1.2, 1.3, 1.5, 1.6, 1.8, 1.11, 2.5_

- [x] 4. Add the texts and the warning texts
  - Add the messages of §12, `fillText` and `warningText`. Add `auth.actionForbidden` to the error table in the design of `foundation-auth`, because a test compares both.
  - Prototype: `src/lib/i18n/messages/academics.ts` (goes into `ar.ts`), `src/lib/i18n/warnings.ts`
  - Files: `src/lib/i18n/messages/ar.ts`, `src/lib/i18n/warnings.ts`, `src/lib/i18n/index.ts`, `.kiro/specs/foundation-auth/design.md`, `tests/unit/i18n/messages.test.ts`, `tests/unit/i18n/warnings.test.ts`
  - Tests: every quoted Arabic text, warning, reason and label of the requirements exists exactly; each warning text gets its numbers and names; no `{…}` is left over
  - _Requirements: 1.2, 15.2, 17.1, 18.10_

- [x] 5. Add `runChange` and the audit entries
  - One transaction, the lock through `waitForKeys`, the row of the acting user, up to 3 tries (§6.1). Add the audit actions of 21.1 and `recordAuditLogs`. Hide long numbers in a reason.
  - Prototype: `src/lib/academics/change.ts`, `tests/parallel.test.ts`, `at`, `codes` and `confirm` in `tests/world.ts`
  - Files: `src/lib/academics/change.ts`, `src/lib/academics/index.ts`, `src/lib/audit/index.ts`, `src/lib/db/queries/audit-logs.ts`, `src/lib/db/queries/academic-changes.ts`, `tests/integration/academics/world.ts`, `tests/integration/academics/change.test.ts`, `tests/integration/audit-log.test.ts`
  - Tests: parallel changes run one after the other and each sees what the one before saved; the busy message after 5 seconds; a lost deadlock is repeated and saved once; 60 rounds next to the real deactivation of accounts without a deadlock; a deactivated admin changes nothing; a failed audit entry leaves nothing saved; an automatic entry has no user and `automatic: true`; 7 or more digits (0123 or ٠١٢٣) in a reason are hidden
  - _Requirements: 1.7, 20.10, 20.11, 21.1, 21.4, 21.5, 21.6, 21.13_

### Phase 2: Rules and permissions

**Model:** Opus. **Design:** §4, §8, §9, §10.3, §11.

- [x] 6. Load the state of students and classes
  - Prototype: `src/lib/academics/state.ts`. Correct it: `resultAt` is a moment, and an enrollment has `startActionId`
  - Files: `src/lib/db/queries/academic-state.ts`, `src/lib/academics/state.ts` (types only), `tests/integration/academics/state.test.ts`
  - Tests: every field of a student with several classes, a result, a mistake and a moved enrollment; the number of queries is the same for 1 and 100 students; only the recitation entry in use counts
  - _Requirements: 16.8, 21.9_

- [x] 7. Add the status rules
  - `membershipStatus`, `enrollmentStatus`, `endingWith`, the latest main membership, the label of a class for the student, W1 and W8, W11, allowed start days.
  - Prototype: first and last part of `src/lib/academics/rules.ts`. Correct the status and add `endingWith` from §4
  - Files: `src/lib/academics/rules.ts`, `tests/unit/academics/status.test.ts`
  - Tests: each row of 17.1, also a result after a leaving; `endingWith` one day before, on and after the last day of a semester; an ended membership has no active enrollment, on the last day itself and after a later change of the semester dates; a class with an open and an ended membership; W1 with the real count, and none when the count stays the same or falls; W11 only for the first main membership in year 3; start days before, in and after the year
  - _Requirements: 2.5, 2.11, 9.1, 9.2, 11.6, 13.7, 16.12, 16.14, 17.1, 17.2_

- [x] 8. Add repeats, left-out subjects and the counted study year
  - Prototype: middle part of `src/lib/academics/rules.ts`. Correct `leftOutSubjects` from §8.1
  - Files: `src/lib/academics/rules.ts`, `tests/unit/academics/counted-year.test.ts`
  - Tests: all four sources of the counted year; a subject that ended early is no repeat; mistakes are ignored; a subject left out in two classes is listed once; not left out when it was removed, when the membership ended early, or when it was added after the result, also on the same day; left out again when the result is withdrawn
  - _Requirements: 10.2, 10.3, 10.4, 10.7, 10.8, 10.9, 10.10, 12.12, 15.11_

- [x] 9. Check permissions for actions of this spec
  - Add `authorizeChange`. The scan test accepts it only at the start of a Server Action, and only if the action stops when the result is null. `next-mocks.ts` gets `headers()` and `refresh()` if they are missing. Add a test that finds writes to the new tables outside `src/lib/academics/` and `src/lib/db/queries/`.
  - Prototype: `src/lib/academics/server-context.ts`
  - Files: `src/lib/academics/server-context.ts`, `tests/unit/auth/authorization-coverage.test.ts`, `tests/unit/academics/writes.test.ts`, `tests/integration/setup/next-mocks.ts`, `tests/integration/academics/authorize.test.ts`
  - Tests: each role; no session and an expired session redirect to `/login`; the scan refuses an action without the check, with the check in a comment, and one that ignores null
  - _Requirements: 1.12, 20.1, 20.2, 20.3, 20.8_

### Phase 3: Years, subjects, classes and teachers

**Model:** Opus. **Design:** §7.1 to §7.4. Operations and thin Server Actions, without pages. Standard tests for each operation. Tests create students directly through `world.ts`.

- [x] 10. Academic years and subjects
  - Files: `src/lib/academics/structure.ts`, `src/lib/academics/index.ts`, `src/lib/db/queries/academic-changes.ts`, `src/app/actions/academic-years.ts`, `src/app/actions/subjects.ts`, `tests/integration/academics/years-subjects.test.ts`
  - Tests: the filled-in dates of a new year, with and without an earlier year; the name "2026-2027"; each date error, also for a year that shares only one day with another; W7 counts each student once; a date change ends no membership, enrollment or assignment; subject names with extra spaces; a renamed subject has the new name in past classes; stopping and making available again
  - _Requirements: 2.1, 2.3, 2.4, 2.6, 2.7, 2.8, 2.9, 2.10, 2.11, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 21.1, 21.2_

- [x] 11. Create classes with their subjects
  - Also `setNextClass`. Set `created_at` of a class subject to the time of the change.
  - Files: `src/lib/academics/structure.ts`, `src/lib/db/queries/academic-changes.ts`, `src/app/actions/classes.ts`, `tests/integration/academics/classes.test.ts`
  - Tests: several classes in one study year; a class in the middle of the year, without subjects, and of study year 1 in every academic year; W2, W3 and W4 together in one answer; a new and an existing offering, also shared between study years; an offering of another year, semester or subject; a stopped subject cannot be picked; a next class of the wrong study year or an earlier year
  - _Requirements: 2.12, 3.5, 4.1, 4.2, 4.3, 4.4, 4.5, 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.8, 5.9, 5.10, 15.3_

- [x] 12. Add and remove class subjects with students
  - Prototype: `endRows` in `src/lib/academics/main-membership.ts`
  - Files: `src/lib/academics/structure.ts`, `src/lib/db/queries/academic-changes.ts`, `src/app/actions/classes.ts`, `tests/integration/academics/class-subjects.test.ts`
  - Tests: only the selected students are enrolled, with the right counted year; W1 and W8 per student; removing ends active enrollments, keeps completed ones and does not touch other classes; an empty subject-only membership ends; an offering without a class stays; one audit entry per student
  - _Requirements: 5.11, 5.12, 5.13, 5.14, 5.15, 5.16, 8.10, 9.3, 21.3, 21.8_

- [x] 13. Change a class
  - Name, study year and academic year.
  - Files: `src/lib/academics/structure.ts`, `src/lib/db/queries/academic-changes.ts`, `src/app/actions/classes.ts`, `tests/integration/academics/class-changes.test.ts`
  - Tests: W6 also when all students have left; a new study year changes only counted years that came from this class; a new academic year moves offerings, enrollments and assignments; W1 and W8 for each student; refused when an offering serves another class, or has counting enrollments through one; completed enrollments of students who left stay completed after the move
  - _Requirements: 4.7, 4.8, 4.9, 4.10, 4.11, 9.3_

- [x] 14. Assign teachers
  - Files: `src/lib/academics/structure.ts`, `src/lib/db/queries/academic-changes.ts`, `src/app/actions/offerings.ts`, `tests/integration/academics/assignments.test.ts`
  - Tests: several teachers; today, an earlier day, a day before the year, a future day, and today before the year starts; not a teacher; deactivated teacher; a second open assignment, also with parallel requests; assigning again keeps the old row; deactivation changes no assignment
  - _Requirements: 6.1, 6.2, 6.4, 6.5, 6.6, 6.7, 6.9, 6.10, 6.13, 20.11_

### Phase 4: Pages for the structure

**Model:** Sonnet. **Design:** §10.1, §10.4, §10.6. Every page: first `requireAuth()` and `requireRole()`, works at 360px, has an empty text and "الصفحة غير موجودة" for a wrong ID, and links only to pages that exist already.

- [x] 15. Build the warning dialog and the shared parts
  - `ConfirmDialog` gets `children`. Add `useChange`, `WarningDialog`, `Select`, `Pagination` and `StatusBadge`. Reuse a part from the account list if it exists.
  - Prototype: `src/components/academics/use-change.ts`
  - Files: `src/components/ui/ConfirmDialog.tsx`, `src/components/ui/Select.tsx`, `src/components/ui/Pagination.tsx`, `src/components/ui/StatusBadge.tsx`, `src/components/academics/use-change.ts`, `src/components/academics/WarningDialog.tsx`, `tests/unit/components/warning-dialog.test.tsx`, `tests/unit/components/ui.test.tsx`
  - Tests: title, question and both buttons; all warnings in one dialog, under the name of each student; "رجوع" sends nothing and the form keeps its values; "متابعة" sends the same input with the confirmation; a student is taken out; new warnings replace the old ones; an error has no "متابعة"; the badge always has text; the buttons stay visible when the list is long
  - _Requirements: 1.1, 1.3, 1.4, 1.5, 1.6, 1.10, 17.5_

- [x] 16. Build the pages for academic years and subjects
  - Add the links of admin to `Navigation` and the dashboard: a bar at the bottom on phones.
  - Files: `src/app/admin/academic-years/page.tsx`, `src/app/admin/academic-years/[id]/page.tsx`, `src/app/admin/subjects/page.tsx`, `src/app/not-found.tsx`, `src/app/admin/dashboard/page.tsx`, `src/components/academics/AcademicYearForm.tsx`, `src/components/academics/SubjectList.tsx`, `src/components/layout/Navigation.tsx`, `src/components/layout/NavLink.tsx`, `src/lib/db/queries/academic-lists.ts`, `tests/integration/academics/pages-structure.test.ts`
  - Tests: the form is filled in and two dates are empty; the note without a first-year class; the number of students without a result after the year has ended; the link of the open page is marked, also on pages below it
  - _Requirements: 2.1, 2.3, 2.13, 2.14, 3.1, 3.5, 3.6, 18.1, 18.10, 18.11_

- [x] 17. Build the class list and the class forms
  - Files: `src/app/admin/classes/page.tsx`, `src/app/admin/classes/create/page.tsx`, `src/app/admin/classes/[id]/edit/page.tsx`, `src/components/academics/ClassForm.tsx`, `src/components/academics/ClassName.tsx`, `src/lib/db/queries/academic-lists.ts`, `tests/integration/academics/pages-classes.test.ts`
  - Tests: the current year by default, else the next one; filters by academic year and study year; 20 per page; a class is always shown with study year and academic year; subjects for both semesters in the form
  - _Requirements: 4.6, 4.7, 5.1, 18.1, 18.2, 18.7_

- [x] 18. Build the class page with its subjects
  - Subjects by semester, adding and removing a subject, the next class. Task 25 adds the students.
  - Files: `src/app/admin/classes/[id]/page.tsx`, `src/app/admin/classes/[id]/subjects/add/page.tsx`, `src/components/academics/ClassSubjects.tsx`, `src/components/academics/AddSubjectForm.tsx`, `src/components/academics/NextClassForm.tsx`, `src/lib/db/queries/academic-lists.ts`, `tests/integration/academics/pages-classes.test.ts`
  - Tests: a new offering is selected first, and existing ones are shown with their classes, teachers and a note; students with fewer than 3 subjects are selected; only fitting classes are offered as the next class
  - _Requirements: 5.6, 5.7, 5.11, 15.3, 18.3_

- [x] 19. Build the offering page with its teachers
  - Files: `src/app/admin/offerings/[id]/page.tsx`, `src/components/academics/OfferingTeachers.tsx`, `src/lib/db/queries/academic-lists.ts`, `tests/integration/academics/pages-offering.test.ts`
  - Tests: open and ended assignments with dates; "لا يوجد معلم", "لا يوجد معلم نشط" and "غير نشط"; the start date is filled in with today; the students with their class, 20 per page
  - _Requirements: 6.1, 6.3, 6.7, 6.10, 6.11, 18.4, 18.7_

### Phase 5: Adding students, leaving and undo

**Model:** Opus. **Design:** §4, §7.5, §7.6, §8.2. Standard tests for each operation.

- [x] 20. Write the planner `planMain`
  - A pure function for adding, transfer and placement.
  - Prototype: first part of `src/lib/academics/main-membership.ts`. Replace the parts that §7.5 shows: `endingWith` on the chosen date, and `later`
  - Files: `src/lib/academics/main-membership.ts`, `tests/unit/academics/plan-main.test.ts`
  - Tests: each row of the table in §7.5; the same with a date before, on and after the last day of semester 1; a subject that ended early is no repeat, a completed one is; a moved and completed enrollment gives a later repeat the new study year; singles; existing single subjects in the same class are kept; W1, W8, W9, W11, W12 and W18
  - _Requirements: 7.7, 7.9, 7.14, 9.2, 10.2, 10.3, 10.4, 13.3, 13.4, 13.5, 13.7_

- [x] 21. Add students to a class
  - Save the plans with a fixed number of queries.
  - Prototype: `savePlans`, `moveEnrollment` and `addStudents` in `src/lib/academics/main-membership.ts`, `src/app/actions/class-students.ts`, and the tests for several students, start dates, two main memberships and 100 students
  - Files: `src/lib/academics/main-membership.ts`, `src/lib/db/queries/academic-changes.ts`, `src/app/actions/class-students.ts`, `tests/integration/academics/add-students.test.ts`, `tests/integration/academics/parallel.test.ts`
  - Tests: one and several students; refused students are listed and the others saved; W4 once per subject, W9 and W10; start dates today, earlier, before the year, in the future, and before the other main membership; W10 with a past date before and after the end of semester 1; a student who left is added again; a student in year 4 without earlier years; 20 rounds of two main memberships at the same time; adding a student while a subject is removed from the class never leaves an active enrollment in it; 100 students in one action
  - _Requirements: 1.6, 1.7, 1.8, 1.9, 1.10, 7.1, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 7.9, 7.10, 7.11, 7.12, 7.13, 7.16, 7.17, 9.3, 16.13, 20.9, 20.11, 21.3_

- [x] 22. Record leaving, removal and "أُضيف بالخطأ"
  - Also `hasAcademicRecords`, which finds nothing until specs 5, 7 and 8. A test replaces it to see W16.
  - Prototype: `endMembership` and `markAddedByMistake` in `src/lib/academics/corrections.ts`. The leaving uses `endingWith` with the chosen date
  - Files: `src/lib/academics/corrections.ts`, `src/lib/academics/later-specs.ts`, `src/lib/db/queries/academic-changes.ts`, `src/app/actions/class-students.ts`, `tests/integration/academics/leaving.test.ts`
  - Tests: the table "Recording a leaving late" of §4, row by row; left on the last day of a semester and recorded on that day; semester dates changed afterwards; an enrollment that started after the chosen day; the semester that has not started ends too; other classes stay; empty reason; a future date and one before the start; a mark on an open class, on one that was left, and on one with a result; W16
  - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.9, 12.7, 12.8, 12.9, 21.2, 21.12_

- [x] 23. Undo a leaving, a transfer or a mark
  - Prototype: `planUndo` and `undoMembership` in `src/lib/academics/corrections.ts`, and the undo tests of `tests/scenarios.test.ts`. Replace step 5 with the code of §7.6
  - Files: `src/lib/academics/corrections.ts`, `src/lib/db/queries/academic-changes.ts`, `src/app/actions/class-students.ts`, `tests/unit/academics/plan-undo.test.ts`, `tests/integration/academics/undo.test.ts`
  - Tests: each step of §7.6; the undo gives back the same counting enrollments for a leaving, a mark and a transfer through W10, recorded on the same day and late; examples B and C of §8.2; what the undone transfer started ends, also completed subjects; a subject removed from the class before and after the recording; an empty subject-only membership is not opened; a mark on a class that was left gives back "left"; W1, W8, W9, W10 and W11; two undo requests at the same time
  - _Requirements: 12.1, 12.3, 12.4, 12.5, 12.6, 12.7, 12.12, 16.13, 20.10_

### Phase 6: Pages for the students of a class

**Model:** Sonnet. **Design:** §10.1, §10.4, §10.5, §10.6, and the page rules of phase 4.

- [x] 24. Build the student picker and the page for adding students
  - The search uses the query of the account list with the role STUDENT. It does not return the phone number.
  - Files: `src/app/admin/classes/[id]/students/add/page.tsx`, `src/components/academics/StudentPicker.tsx`, `src/components/academics/AddStudentsForm.tsx`, `src/lib/db/queries/users.ts`, `tests/integration/academics/student-search.test.ts`, `tests/unit/components/student-picker.test.tsx`
  - Tests: search by part of a name or phone, also with ٠١٢٣; `****1234` tells equal names apart; the selection stays while searching and turning pages; at most 100; students of the class cannot be selected; subjects whose semester has not ended are selected; refused students are shown with their error; W10 links to the results page once task 41 has built it
  - _Requirements: 1.6, 7.1, 7.2, 7.11, 7.12, 18.7, 18.8_

- [x] 25. Add the students to the class page
  - Files: `src/app/admin/classes/[id]/page.tsx`, `src/components/academics/ClassStudents.tsx`, `src/lib/db/queries/academic-lists.ts`, `tests/integration/academics/pages-classes.test.ts`
  - Tests: label, membership type and number of subjects; all memberships of a student who came back, with dates; search by name; 20 per page in Arabic order; "غير نشط"; the empty text
  - _Requirements: 7.15, 12.11, 17.2, 18.3, 18.7, 18.10_

- [x] 26. Build the academic record of a student
  - Link it from the account list.
  - Files: `src/app/admin/students/[id]/page.tsx`, `src/components/academics/AcademicRecord.tsx`, `src/components/accounts/AccountList.tsx`, `src/lib/db/queries/academic-lists.ts`, `tests/integration/academics/pages-student-record.test.ts`
  - Tests: all memberships and enrollments with dates, labels, exact action, reason and who recorded it; counted years, repeats with the earlier class; left-out subjects with year and class, and "غير مكتملة"; a class marked by mistake; an unknown ID and the ID of a teacher; no full ID number
  - _Requirements: 10.10, 10.11, 11.10, 12.11, 18.1, 18.5, 18.6, 18.11_

- [x] 27. Add leaving, removal, mistake and undo to the pages
  - Files: `src/components/academics/EndDialog.tsx`, `src/components/academics/MembershipActions.tsx`, `src/components/academics/AcademicRecord.tsx`, `src/components/academics/ClassStudents.tsx`, `tests/unit/components/membership-actions.test.tsx`
  - Tests: today is filled in as the end date; the active subjects with other classes are listed; opening a page or a dialog changes nothing; after the undo, subjects that are gone are named; after the undo of a transfer, the page offers "أُضيف بالخطأ" for the other class
  - _Requirements: 11.1, 11.3, 11.7, 11.12, 12.1, 12.5, 12.7_

### Phase 7: Transfer and single subjects

**Model:** Opus. **Design:** §4, §7.5, §7.7, §14. Standard tests for each operation.

- [x] 28. Transfer a student
  - Prototype: `transferStudent` in `src/lib/academics/main-membership.ts`, and the transfer tests of `tests/scenarios.test.ts` and `tests/parallel.test.ts`
  - Files: `src/lib/academics/main-membership.ts`, `src/app/actions/student-record.ts`, `tests/integration/academics/transfer.test.ts`, `tests/integration/academics/parallel.test.ts`
  - Tests: the late transfer of §7.5 with a date before, on and after the last day of semester 1, and its undo; W4, W8, W9, W11 and W12; no false W1 when old subjects end; each wrong date; the attendance day of a moved enrollment is the transfer date; 20 opposite transfers with a shared offering without a deadlock; one student to two classes at the same time
  - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 13.9, 13.10, 13.11, 16.13, 20.11_

- [x] 29. Enroll a student in a single subject
  - Prototype: `src/lib/academics/single-subjects.ts`, and the tests of the limit of 3 in `tests/parallel.test.ts`
  - Files: `src/lib/academics/single-subjects.ts`, `src/lib/db/queries/academic-changes.ts`, `src/app/actions/student-record.ts`, `tests/integration/academics/single-subjects.test.ts`, `tests/integration/academics/parallel.test.ts`
  - Tests: any study year, with and without a main membership; several subject-only memberships; no class, and a class that the offering does not serve; no counted year; W1, W4, W8, W9 and W18; 8 parallel requests for a student with 2 subjects save one, and parallel confirmations of "4" save one
  - _Requirements: 1.8, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.8, 8.9, 9.1, 9.2, 9.4, 10.5, 10.6_

- [x] 30. End a single enrollment and undo it
  - Prototype: `src/lib/academics/single-endings.ts`
  - Files: `src/lib/academics/single-subjects.ts`, `src/lib/db/queries/academic-changes.ts`, `src/app/actions/student-record.ts`, `tests/integration/academics/single-endings.test.ts`
  - Tests: recorded late, with W4; a subject added to a past semester by mistake; a moved enrollment does not end before its membership started; the main membership and its other subjects stay; the last subject ends a subject-only membership, but not while a completed one is left; the undo gives the same back; no undo in a class that has ended; W1, W8 and W9
  - _Requirements: 8.10, 11.1, 11.2, 11.4, 11.8, 12.2, 12.3, 12.4, 12.5_

- [x] 31. Replace a subject and change the counted year
  - Files: `src/lib/academics/single-subjects.ts`, `src/app/actions/student-record.ts`, `tests/integration/academics/single-subjects.test.ts`
  - Tests: replacing one of 3 subjects gives no W1; an error in the second half saves nothing; the counted year with and without W18; going back to the year of the rule also restores its source
  - _Requirements: 9.5, 10.6, 21.1_

- [x] 32. Test random actions
  - A fixed seed, a few hundred steps per run, with dates up to 120 days in the past. The three rules of §14 are checked after each step. The number of seeds can be set for task 57.
  - Files: `tests/integration/academics/random-actions.test.ts`
  - Tests: all operations of phases 5 and 7; the test prints how often each one was saved, refused and undone; it fails when `endingWith` uses today instead of the chosen date (try it once, show the output, then change it back)
  - _Requirements: 7.7, 9.3, 11.6, 12.1, 13.7, 20.11_

### Phase 8: Pages for transfer and single subjects

**Model:** Sonnet. **Design:** §7.5, §10.1, and the page rules of phase 4.

- [x] 33. Build the transfer page
  - The transfer date is in the URL, because the plan depends on it. The plan comes from `planMain`.
  - Files: `src/app/admin/students/[id]/transfer/page.tsx`, `src/components/academics/TransferForm.tsx`, `src/components/academics/PlanList.tsx`, `src/components/academics/MembershipActions.tsx`, `tests/integration/academics/pages-transfer.test.ts`
  - Tests: both classes with their study years; what stays, moves, ends and is new, today and with a date in the past semester; new subjects are selected if their semester has not ended; no internal data in the page response
  - _Requirements: 4.6, 13.1, 13.6, 13.8_

- [x] 34. Build the page for a single subject
  - Also used for replacing a subject.
  - Files: `src/app/admin/students/[id]/subjects/add/page.tsx`, `src/components/academics/SingleSubjectForm.tsx`, `tests/integration/academics/pages-single-subject.test.ts`
  - Tests: only classes that the offering serves; the note about an earlier class for a repeat; the counted year has no value when no rule gives one, and shows the year of the rule otherwise
  - _Requirements: 8.2, 8.7, 9.5, 10.5_

- [x] 35. Add the actions for one enrollment to the academic record
  - End, undo, replace, change the counted year.
  - Files: `src/components/academics/EnrollmentActions.tsx`, `src/components/academics/AcademicRecord.tsx`, `src/components/academics/EndDialog.tsx`, `tests/unit/components/enrollment-actions.test.tsx`
  - Tests: only actions that are possible are shown; undo is offered on the membership when the whole class has ended; the record shows the change after saving
  - _Requirements: 10.6, 10.11, 11.1, 11.8, 12.2, 18.5_

### Phase 9: First security review

**Model:** Opus, a new subagent that wrote none of this code.

- [x] 36. Review phases 1 to 8
  - Use the `permission-review` skill. Try to break it: call each action as teacher, student, visitor and deactivated admin; send extra fields, other IDs, a wrong confirmation, `automatic`; send requests at the same time. Read every query for data that leaves the server.
  - Files: fixes with a test for each problem. Its table is part of `tests/integration/academics/permission-matrix.test.ts` (task 51), because both reviews were done together
  - Tests: a table with every Server Action and admin page of this spec so far, against all five kinds of visitors of §11; a new action without a row in the table makes the test fail; nothing is saved when an action is refused; no phone or ID number in audit entries and logs
  - _Requirements: 1.12, 11.11, 11.12, 20.1, 20.2, 20.3, 20.4, 20.8, 20.9, 20.10, 21.5_

- [x] 59. End waiting changes when the sessions of the user end
  - Found by the security review of the login. After the wait for the lock, `runChange()` looks for a session of the acting user again, for every context of `authorizeChange()`. Automatic changes, seeds and tests with their own context work without a session.
  - Files: `src/lib/academics/change.ts`, `src/lib/academics/server-context.ts`, `tests/integration/academics/authorize.test.ts`, `tests/unit/academics/writes.test.ts`
  - Tests: an action that waits while another admin changes the phone number of its user saves nothing; a newer login does not stop a change; a file in `src/app/` that makes its own context is refused
  - _Requirements: 20.12_

- [x] 60. Refuse old pages of an academic year and a class
  - Found by the security review of phases 3 and 4. The forms send all their fields, so an old page brought back the study year, class or dates that another admin had changed. The page now also sends what it showed.
  - Files: `src/lib/academics/structure.ts`, `src/app/actions/academic-years.ts`, `src/app/actions/classes.ts`, `src/components/academics/AcademicYearForm.tsx`, `src/components/academics/ClassForm.tsx`, `tests/integration/academics/class-changes.test.ts`, `tests/integration/academics/years-subjects.test.ts`
  - Tests: an old page saves nothing; the same request twice is no mistake; the actions refuse input without `shown`
  - _Requirements: 20.13_

### Phase 10: Year result and placement

**Model:** Opus. **Design:** §7.5, §7.8, §8.2, §9. Standard tests for each operation.

- [x] 37. Record and change year results
  - One operation for one or several memberships.
  - Prototype: `recordYearResult` in `src/lib/academics/corrections.ts`. Extend it to several memberships, and save `result_at`
  - Files: `src/lib/academics/year-results.ts`, `src/lib/db/queries/academic-changes.ts`, `src/app/actions/class-students.ts`, `tests/integration/academics/year-results.test.ts`
  - Tests: both results; the enrollments of an open membership are completed; W13, W14 and W17; a result for a student who left keeps the end date, the reason and the ended enrollments; a subject-only membership with an active subject, and with only completed ones; several students with one warning each; the same result again saves nothing; changing it does not move `result_at`
  - _Requirements: 8.11, 14.1, 14.2, 14.3, 14.4, 14.5, 14.6, 14.7, 14.8, 14.9, 14.11, 14.13, 21.10_

- [x] 38. Withdraw a result
  - Files: `src/lib/academics/year-results.ts`, `src/app/actions/class-students.ts`, `tests/integration/academics/year-results.test.ts`
  - Tests: back to open, and back to "left"; another open main membership closes with W10; W9 and W11; all orders of leaving, result, mistake, withdrawal and undo
  - _Requirements: 14.12, 14.14, 16.13_

- [x] 61. Changes for grades
  - What spec 8 needs from the finished tasks 37, 38 and 45, and the hooks of task 40. The texts were corrected in 8.11, 14.13, 15.2 and 21.10, and in §6.1, §7.8, §8.1 and §9.
  - `recordYearResultIn(c, …)` with `result: null` for withdrawing. The empty `resultWarnings()` and `placeAfter()` in `later-specs.ts`. `afterCommit` in `Change`, also for `changeAccount()`. `semester` in `LeftOut`. `placeAfter()` after a passed year 3 recitation, a next class and a reactivation.
  - Files: `src/lib/db/after-commit.ts`, `src/lib/academics/change.ts`, `src/lib/academics/year-results.ts`, `src/lib/academics/later-specs.ts`, `src/lib/academics/rules.ts`, `src/lib/academics/recitations.ts`, `src/lib/academics/structure.ts`, `src/lib/accounts/change.ts`, `src/lib/accounts/account-status.ts`, `tests/integration/academics/for-grades.test.ts`
  - Tests: an automatic result of a subject-only membership with an active subject is saved, the same by admin is `staleData`; an automatic change of it with a later main class goes on, the same for a main class stops with W17; an automatic withdrawal for a subject-only membership, also of a deactivated student; an error in `afterCommit` leaves the saved change and the answer as they are; `afterCommit` runs once after a deadlock, and not after a refused change; the three calls of `placeAfter()`; the semester of a left-out subject
  - _Requirements: 8.11, 14.12, 14.13, 21.10_

- [x] 39. Place a student in the new year
  - Also the waiting list query and its reasons. Split `placeStudentIn` into `planPlacement(tx, input, today)` and saving.
  - Prototype: `placeStudent` in `src/lib/academics/main-membership.ts`, `waitingStudents` in `src/lib/academics/access.ts`, example A and the automatic test in `tests/scenarios.test.ts`
  - Files: `src/lib/academics/main-membership.ts`, `src/lib/academics/access.ts`, `src/lib/db/queries/academic-lists.ts`, `src/app/actions/student-record.ts`, `tests/integration/academics/placement.test.ts`
  - Tests: example A of §8.2; every reason of 15.2, also several at once; ناجح in year 4 is not on the list; W1, W4, W8, W9, W10, W11, W15 and W18; an error in one single subject saves nothing; all, some and none of the subjects again; two placements at the same time
  - _Requirements: 15.1, 15.2, 15.6, 15.8, 15.9, 15.10, 15.11, 16.13, 17.3, 20.11_

- [x] 40. Place several students, and run as an automatic change
  - Files: `src/lib/academics/main-membership.ts`, `src/app/actions/student-record.ts`, `tests/integration/academics/placement.test.ts`, `tests/integration/academics/automatic.test.ts`, `tests/integration/academics/random-actions.test.ts`
  - Tests: a student who took one of the subjects before is refused and the others are placed; an automatic result goes on with W13; an automatic placement stops for each other warning, returns the reasons, and the student stays on the waiting list with the result; the second try works after a passed recitation (the test inserts the entry, because task 45 comes later); automatic changes use today and are marked in the audit entry; no Server Action can start an automatic change; the random actions include results, withdrawal and placement; `planPlacement` gives the same warnings as the stopped placement and changes nothing
  - _Requirements: 1.11, 15.12, 21.6, 21.10, 21.11, 21.13_

### Phase 11: Pages for results and placement

**Model:** Sonnet. **Design:** §10.1, and the page rules of phase 4.

- [x] 41. Build the results page of a class
  - Files: `src/app/admin/classes/[id]/results/page.tsx`, `src/components/academics/ResultsForm.tsx`, `src/components/academics/MembershipActions.tsx`, `src/components/academics/AddStudentsForm.tsx`, `tests/integration/academics/pages-results.test.ts`
  - Tests: several students with one result; the left-out subjects are beside each name before saving; change and withdraw a result; the result of a subject-only membership with its note, only when no subject is active; the dialog with W10 links here
  - _Requirements: 7.6, 8.11, 14.1, 14.9, 14.10, 14.11, 14.12_

- [x] 42. Build the waiting list
  - Files: `src/app/admin/waiting/page.tsx`, `src/components/academics/WaitingList.tsx`, `src/app/admin/dashboard/page.tsx`, `src/components/layout/Navigation.tsx`, `tests/integration/academics/pages-waiting.test.ts`
  - Tests: old class, result, left-out subjects and all reasons; 20 per page; deactivated students only when admin shows them; placing several students, with the refused ones named
  - _Requirements: 15.1, 15.2, 15.12, 15.14, 18.1, 18.10_

- [x] 43. Build the placement page
  - Files: `src/app/admin/students/[id]/place/page.tsx`, `src/components/academics/PlacementForm.tsx`, `src/components/academics/WaitingList.tsx`, `tests/integration/academics/pages-placement.test.ts`
  - Tests: fitting classes first; the next class is selected for ناجح, and no class for لم ينجح; an unfitting next class counts as not set; the message when no class fits; new subjects, earlier subjects and repeats by semester; the failed subjects of a student who stays start as repeated
  - _Requirements: 4.6, 15.4, 15.5, 15.7, 15.10, 15.13, 15.15_

### Phase 12: Recitation, access and views

**Model:** Opus. **Design:** §7.9, §9, §11.

- [x] 44. Add the access functions for later specs
  - Prototype: `src/lib/academics/access.ts`, `tests/access.test.ts`. `subjectsByClass` compares with `result_at`
  - Files: `src/lib/academics/access.ts`, `src/lib/academics/index.ts`, `src/lib/db/queries/academic-state.ts`, `tests/integration/academics/access.test.ts`
  - Tests: each row of 21.7 for a class and an offering, also after a transfer whose new class was a mistake; a removed subject stays connected to the class, one added after the result does not; a teacher loses access with the end of the assignment, not with a deactivation, and has it again after a reactivation; the books of ended assignments; a wrong ID
  - _Requirements: 6.8, 6.12, 21.7, 21.8, 21.9, 21.12_

- [x] 45. Record the year 3 recitation
  - Standard tests for each operation.
  - Files: `src/lib/academics/recitations.ts`, `src/lib/db/queries/academic-changes.ts`, `src/app/actions/recitations.ts`, `tests/integration/academics/recitations.test.ts`
  - Tests: admin for any student, also with an old date; a teacher only for an own student whose enrollment did not end early; the same answer for another student and an unknown ID; no result, a future date; a second entry of a teacher after اجتاز; the entry in use with equal dates; the same entry sent twice, also at the same time; change and cancel keep the old values; a teacher cannot change or cancel; no membership changes; W11 follows the entry in use
  - _Requirements: 16.2, 16.3, 16.4, 16.5, 16.6, 16.7, 16.8, 16.9, 16.10, 16.11, 16.12, 16.15, 20.9_

- [x] 46. Add the views and queries for teachers and students
  - The permission is part of each query. `views.ts` returns only the fields of §11.
  - Files: `src/lib/academics/views.ts`, `src/lib/db/queries/academic-lists.ts`, `tests/integration/academics/views.test.ts`
  - Tests: the exact keys of each view; a teacher sees only offerings with an open assignment, and only students whose enrollment did not end early; a student never gets a class marked by mistake or data of others; a wrong ID, a forbidden ID and a text that is no ID give the same answer; "موادي الحالية" leaves out classes that were left or have a result; one class with several memberships appears once
  - _Requirements: 11.11, 12.10, 17.2, 19.1, 19.3, 19.5, 19.6, 19.8, 19.14, 20.5, 20.6, 20.7, 20.8_

### Phase 13: Recitation, teacher and student pages

**Model:** Sonnet. **Design:** §10.2, §10.6, §11. Pages show only what `views.ts` gives. Works at 360px.

- [x] 47. Build the recitation form and its history for admin
  - Files: `src/components/academics/RecitationForm.tsx`, `src/components/academics/RecitationHistory.tsx`, `src/components/academics/AcademicRecord.tsx`, `tests/unit/components/recitation-form.test.tsx`, `tests/integration/academics/pages-student-record.test.ts`
  - Tests: title, no result selected, today filled in; the entry ID is made once per form; all entries with who entered them, old values and cancelled ones
  - _Requirements: 16.1, 16.2, 16.10, 16.11, 18.5_

- [x] 48. Build the teacher pages
  - Files: `src/app/teacher/offerings/page.tsx`, `src/app/teacher/offerings/[id]/page.tsx`, `src/app/teacher/offerings/[id]/students/[studentId]/recitation/page.tsx`, `src/components/academics/OfferingStudents.tsx`, `src/app/teacher/dashboard/page.tsx`, `src/components/layout/Navigation.tsx`, `tests/integration/academics/pages-teacher.test.ts`
  - Tests: subject, semester, year, classes and number of students; search by name, filter by class, 20 per page; the result in use and its date only; the form is hidden after اجتاز; the empty text; the page source has no phone, ID number or other subject
  - _Requirements: 16.1, 16.9, 18.9, 19.1, 19.2, 19.3, 19.4, 19.5_

- [x] 49. Build the class pages of the student
  - Files: `src/app/student/classes/page.tsx`, `src/app/student/classes/[id]/page.tsx`, `src/app/student/dashboard/page.tsx`, `src/components/academics/StudentClasses.tsx`, `src/components/layout/Navigation.tsx`, `tests/integration/academics/pages-student.test.ts`
  - Tests: newest year first, one label per class as text; the old and the new class of a repeated year; the subjects of a subject-only membership in the list too; the empty text; no action, reason, recorder or other student in the page source
  - _Requirements: 11.11, 12.10, 17.1, 17.3, 17.4, 17.5, 18.9, 19.6, 19.7, 19.13, 19.14_

- [x] 50. Build the page "موادي الحالية"
  - Files: `src/app/student/subjects/page.tsx`, `src/components/academics/StudentSubjects.tsx`, `src/components/layout/Navigation.tsx`, `tests/integration/academics/pages-student.test.ts`
  - Tests: subjects by semester with dates and class; "إعادة" with the counted year; "مواد مؤجلة"; the recitation without who entered it; the empty text
  - _Requirements: 18.9, 19.8, 19.9, 19.10, 19.11, 19.12_

### Phase 14: Second security review

**Model:** Opus, a new subagent that wrote none of this code.

- [x] 51. Review phases 10 to 13 and complete the permission matrix
  - Found and fixed: several admin pages failed with an ID in capital letters; a completed subject could end after the day of leaving, which gave access again (21.7); an old page could bring an old next class back (20.13)
  - Use the `permission-review` skill, as in task 36, and compare each page and action with §11.
  - Files: fixes with a test for each problem, and `tests/integration/academics/permission-matrix.test.ts` (with all cases of task 36). It sends real requests, so it needs `npm run build`
  - Tests: every page and action of this spec against admin, teacher, student, visitor and deactivated account; own, other and unknown IDs; a teacher whose assignment has just ended; a page or action without a row makes the test fail; the full responses of the teacher and student pages, not only the visible text
  - _Requirements: 11.11, 12.10, 16.5, 16.6, 19.5, 19.14, 20.1, 20.2, 20.3, 20.4, 20.5, 20.6, 20.7, 20.8_

### Phase 15: Seeds and end-to-end tests

**Model:** Sonnet. **Design:** §14. The tests use the Playwright setup of `foundation-auth` task 38 at 360×640 and 1280×720, with its own test database and years relative to the real date.

- [x] 52. Extend the development seed
  - The parts are in `scripts/dev-seed/`, one file for each area. A later spec adds its own file and one line in `index.ts`.
  - Two academic years, classes of several study years, a shared offering, teachers, and students who are current, left, transferred, waiting and repeating. Use the operations, not direct inserts, so audit entries exist.
  - Files: `scripts/dev-seed.ts`, `scripts/dev-seed/`, `tests/integration/seed-dev.test.ts`, `tests/integration/seed-dev-data.test.ts`, `tests/unit/seed/years.test.ts`
  - Tests: running it twice, or on a database with the older seed, does not fail or duplicate; it still refuses production; the waiting list and one student page have data
  - _Requirements: 15.1, 21.1_

- [x] 53. Test the admin work in the browser
  - Files: `tests/e2e/academic-structure.spec.ts`, `tests/e2e/class-students.spec.ts`
  - Tests: create a year, subjects and a class; assign a teacher; add students, with W1 and "رجوع", then "متابعة"; leave with a past date and undo; transfer with a date and undo, then "أُضيف بالخطأ"; a single subject; warnings that changed while the dialog was open
  - _Requirements: 1.1, 1.4, 1.8, 2.1, 5.1, 6.1, 7.1, 11.12, 12.1, 13.8_

- [x] 54. Test the change of the year in the browser
  - Files: `tests/e2e/year-change.spec.ts`
  - Tests: record results for several students; waiting list and next class; place several students; place one with a repeat; W11, then the recitation, then no W11; the labels on the student's page
  - _Requirements: 14.9, 15.1, 15.4, 15.7, 15.12, 16.1, 17.1_

- [x] 55. Test the teacher and student pages, permissions and layout in the browser
  - Files: `tests/e2e/academic-pages.spec.ts`, `tests/e2e/permissions.spec.ts`, `tests/e2e/accessibility.spec.ts`
  - Tests: every page of this spec for every role and without a login; no horizontal scrolling at 360px; touch targets of 44×44px; keyboard, focus and contrast; long names, long lists and dialogs; "الصفحة غير موجودة"; network responses of a teacher and a student without private data
  - _Requirements: 18.1, 18.9, 18.11, 19.3, 19.6, 19.8, 20.3, 20.4_

### Phase 16: Final check

**Model:** Opus for tasks 57 and 58, a new subagent.

- [ ] 56. 👤 **YOU**: Check the pages on your phones, and the new texts
  - **One session for all phone tests:** `docs/phone-test.md`, steps 6–9, 36–38 and 57. It covers this task.
  - Fill the local database with test data, then start the site for the phones as in `foundation-auth` task 41. Stop the server with Control + C when you finish.

    ```bash
    cd "/Users/mohammadsbetany/GitHub Projects/Alakademia-Al3lmeya"
    npm run seed:dev
    export PHONE_HOST=$(ipconfig getifaddr en0)
    echo "Open on the phone: http://$PHONE_HOST:3000/login"
    npm run dev -- -H 0.0.0.0
    ```

  - Files: none
  - Check: add a student to a class, record a leaving and undo it, transfer a student, place a student from the waiting list. Look at the pages of a teacher and a student. Read the texts under "NEW TEXTS" in §12 of the design
  - _Requirements: 18.9, 18.10_

- [x] 57. Check every requirement
  - Run `npm run check`, all end-to-end tests, and the random actions with 40 seeds. Review with the `permission-review` and `arabic-rtl-review` skills.
  - Go through all 254 criteria in `requirements.md` and show in the chat the test or file that proves each one. Report anything missing instead of marking it done.
  - Files: `.kiro/specs/academic-structure/tasks.md`, plus fixes if a check fails
  - Tests: all unit, integration and end-to-end tests, and the production build
  - _Requirements: all_

- [x] 58. Delete the prototype and update the documents
  - First check that nothing outside the folder uses it, and that each of its tests has an equal test in the project. Git keeps the old files.
  - Files: `.kiro/specs/academic-structure/prototype/` (deleted), `.kiro/specs/academic-structure/design.md`, `docs/progress.md`
  - Tests: `npm run check` passes without the folder; no file mentions it any more, except this plan
  - _Requirements: none, cleaning up_

- [x] 62. Delete an empty class, subject or academic year: database and operations
  - The migration `delete_what_is_empty`: the trigger function `refuse_delete_in_use()` on three tables, and a longer list in `set_site_rights()`. The three operations with their queries, audit entries and Server Actions (§7.10).
  - Tests: every kind of row that points to the thing stops it, also for the owner of the tables; parallel requests; the rights of the app; wrong roles; the audit entries
  - _Requirements: 3.7, 4.12, 21.1, 22.1, 22.2, 22.3, 22.6, 22.7, 22.8, 22.9_

- [x] 63. Delete an empty class, subject or academic year: pages
  - The button with its dialog on the subjects page, the page of a year and the page that edits a class. The texts and the guide for admin.
  - Tests: the button only while it is empty, the dialog with the name, the way back to the list; in the browser at 360 px and on a computer
  - _Requirements: 22.4, 22.5, 22.10_

- [x] 64. The list of the times that admin continued after a warning
  - Files: `src/lib/db/queries/continued-warnings.ts`, `src/lib/continued-warnings/`, `src/app/admin/continued-warnings/page.tsx`, `src/app/admin/dashboard/page.tsx`
  - Tests: `integration/academics/continued-warnings`, `unit/i18n/continued-warnings`
  - _Requirements: 1.13, 1.14, 1.15, 1.16, 1.17_

## Later work (2026-12-28)

Work after the plan above, by branches that the project manager reviewed and merged. Each line names the criteria or the design section that describe it. No numbers, so a later task keeps its own. `lane/mut-access` and `lane/mut-grades` added only tests.

- [x] `lane/desktop-ideas`, idea 10: one menu of actions for each student of a class (`ActionMenu`). _Requirements: 18.12; design §10.4_
- [x] `lane/fix-academics`: the transfer plan shows a subject of both classes once, the waiting list names each reason once, the dashboard has the number of waiting students. _Requirements: 13.8, 15.2, 18.1_
- [x] `lane/speed-grades`: `placeStudentsIn()` and `planPlacements()` for groups of students, one read of the grades for `resultWarnings()`. _Design: §7.8 (rules 7 and 8), and "For spec 8" in §9_
- [x] `lane/time-edges`: `commitBefore()` in `runChange()`, the time after the wait for changes that waited for a lock, and `hebronEndDay()`: an end at 00:00 belongs to the day before. _Requirements: 2.5; design §2.2, §6.1, §6.2 ("Too late")_
- [x] `lane/races`: a change runs again after a duplicate key, and several waits that pass the limit of a transaction answer `auth.busy`. _Design: §6.2 ("A duplicate", "Waiting")_
- [x] `lane/sec-audit`: an ID number written in groups is hidden in audit entries. _Requirements: 21.5_
- [x] `lane/owner-questions-2`: `hideNumbers()` in `src/lib/security` also hides phone numbers of other countries and passport numbers, and `unlessGone()` answers `staleData` to an upload or a preview whose subject was just deleted. _Requirements: 21.5, 22.6_
- [x] `lane/empty-states`: `EmptyNote` for every empty list, and `FirstStep` on the admin dashboard. _Requirements: 18.10_
- [x] `lane/arabic-words`: the words that the owner chose, `docs/arabic-wording-questions.md`, questions 4, 6, 9, 10, 17, 18, 23. _Requirements: W10, W14, W55; 5.14, 15.1_

## Requirements Coverage

Each entry shows a requirement criterion and the tasks that build or test it. Task 57 checks all of them again and is not counted here. The table was written by a script from the tasks above.

| Requirement | Criterion → tasks |
|---|---|
| 1. Rule Warnings | 1.1 → 15, 53; 1.2 → 3, 4; 1.3 → 3, 15; 1.4 → 15, 53; 1.5 → 3, 15; 1.6 → 3, 15, 21, 24; 1.7 → 5, 21; 1.8 → 3, 21, 29, 53; 1.9 → 21; 1.10 → 15, 21; 1.11 → 3, 40; 1.12 → 9, 36; 1.13 → 64; 1.14 → 64; 1.15 → 64; 1.16 → 64; 1.17 → 64 |
| 2. Academic Years and Semesters | 2.1 → 10, 16, 53; 2.2 → 1; 2.3 → 10, 16; 2.4 → 10; 2.5 → 3, 7; 2.6 → 2, 10; 2.7 → 2, 10; 2.8 → 2, 10; 2.9 → 2, 10; 2.10 → 10; 2.11 → 7, 10; 2.12 → 11; 2.13 → 16; 2.14 → 16 |
| 3. Subject List | 3.1 → 10, 16; 3.2 → 10; 3.3 → 2, 10; 3.4 → 10; 3.5 → 10, 11, 16; 3.6 → 10, 16; 3.7 → 2, 62 |
| 4. Classes | 4.1 → 11; 4.2 → 11; 4.3 → 11; 4.4 → 11; 4.5 → 2, 11; 4.6 → 17, 33, 43; 4.7 → 13, 17; 4.8 → 13; 4.9 → 13; 4.10 → 13; 4.11 → 13; 4.12 → 2, 62 |
| 5. Class Subjects and Offerings | 5.1 → 11, 17, 53; 5.2 → 11; 5.3 → 11; 5.4 → 2, 11; 5.5 → 11; 5.6 → 11, 18; 5.7 → 18; 5.8 → 1, 11; 5.9 → 1, 11; 5.10 → 11; 5.11 → 12, 18; 5.12 → 12; 5.13 → 12; 5.14 → 12; 5.15 → 12; 5.16 → 12 |
| 6. Teacher Assignment | 6.1 → 14, 19, 53; 6.2 → 1, 14; 6.3 → 19; 6.4 → 2, 14; 6.5 → 14; 6.6 → 14; 6.7 → 14, 19; 6.8 → 44; 6.9 → 14; 6.10 → 14, 19; 6.11 → 19; 6.12 → 44; 6.13 → 14 |
| 7. Adding Students to a Class | 7.1 → 21, 24, 53; 7.2 → 24; 7.3 → 21; 7.4 → 21; 7.5 → 21; 7.6 → 21, 41; 7.7 → 20, 21, 32; 7.8 → 2, 21; 7.9 → 20, 21; 7.10 → 21; 7.11 → 21, 24; 7.12 → 21, 24; 7.13 → 21; 7.14 → 20; 7.15 → 25; 7.16 → 21; 7.17 → 21; 7.18 → 57 |
| 8. Single Subjects | 8.1 → 29; 8.2 → 29, 34; 8.3 → 29; 8.4 → 29; 8.5 → 2, 29; 8.6 → 29; 8.7 → 34; 8.8 → 29; 8.9 → 29; 8.10 → 12, 30; 8.11 → 37, 41, 61 |
| 9. Limit of 3 Subjects per Semester | 9.1 → 7, 29; 9.2 → 7, 20, 29; 9.3 → 12, 13, 21, 32; 9.4 → 29; 9.5 → 31, 34 |
| 10. Counted Study Year, Repeats and Left-out Subjects | 10.1 → 1; 10.2 → 8, 20; 10.3 → 8, 20; 10.4 → 8, 20; 10.5 → 29, 34; 10.6 → 29, 31, 35; 10.7 → 8; 10.8 → 8; 10.9 → 8; 10.10 → 8, 26; 10.11 → 26, 35 |
| 11. Leaving and Removal | 11.1 → 22, 27, 30, 35; 11.2 → 22, 30; 11.3 → 22, 27; 11.4 → 22, 30; 11.5 → 22; 11.6 → 7, 22, 32; 11.7 → 22, 27; 11.8 → 30, 35; 11.9 → 2, 22; 11.10 → 26; 11.11 → 36, 46, 49, 51; 11.12 → 27, 36, 53 |
| 12. Correcting Mistakes | 12.1 → 23, 27, 32, 53; 12.2 → 30, 35; 12.3 → 23, 30; 12.4 → 23, 30; 12.5 → 23, 27, 30; 12.6 → 23; 12.7 → 22, 23, 27; 12.8 → 22; 12.9 → 22; 12.10 → 46, 49, 51; 12.11 → 25, 26; 12.12 → 8, 23 |
| 13. Transfer to Another Class | 13.1 → 28, 33; 13.2 → 28; 13.3 → 20, 28; 13.4 → 20, 28; 13.5 → 20, 28; 13.6 → 28, 33; 13.7 → 7, 20, 28, 32; 13.8 → 33, 53; 13.9 → 28; 13.10 → 28; 13.11 → 28 |
| 14. Year Result | 14.1 → 37, 41; 14.2 → 1, 37; 14.3 → 37; 14.4 → 37; 14.5 → 37; 14.6 → 37; 14.7 → 37; 14.8 → 37; 14.9 → 37, 41, 54; 14.10 → 41; 14.11 → 37, 41; 14.12 → 38, 41, 61; 14.13 → 37, 61; 14.14 → 38 |
| 15. Moving to the New Year | 15.1 → 39, 42, 52, 54; 15.2 → 4, 39, 42; 15.3 → 11, 18; 15.4 → 43, 54; 15.5 → 43; 15.6 → 39; 15.7 → 43, 54; 15.8 → 39; 15.9 → 39; 15.10 → 39, 43; 15.11 → 8, 39; 15.12 → 40, 42, 54; 15.13 → 43; 15.14 → 42; 15.15 → 43 |
| 16. Year 3 Recitation | 16.1 → 47, 48, 54; 16.2 → 45, 47; 16.3 → 45; 16.4 → 45; 16.5 → 45, 51; 16.6 → 45, 51; 16.7 → 45; 16.8 → 6, 45; 16.9 → 45, 48; 16.10 → 45, 47; 16.11 → 45, 47; 16.12 → 7, 45; 16.13 → 21, 23, 28, 38, 39; 16.14 → 7; 16.15 → 45; 16.16 → 1 |
| 17. Class Labels | 17.1 → 4, 7, 49, 54; 17.2 → 7, 25, 46; 17.3 → 39, 49; 17.4 → 49; 17.5 → 15, 49 |
| 18. Admin Pages | 18.1 → 16, 17, 26, 42, 55; 18.2 → 17; 18.3 → 18, 25; 18.4 → 19; 18.5 → 26, 35, 47; 18.6 → 26; 18.7 → 17, 19, 24, 25; 18.8 → 24; 18.9 → 48, 49, 50, 55, 56; 18.10 → 4, 16, 25, 42, 56; 18.11 → 16, 26, 55 |
| 19. Teacher and Student Pages | 19.1 → 46, 48; 19.2 → 48; 19.3 → 46, 48, 55; 19.4 → 48; 19.5 → 46, 48, 51; 19.6 → 46, 49, 55; 19.7 → 49; 19.8 → 46, 50, 55; 19.9 → 50; 19.10 → 50; 19.11 → 50; 19.12 → 50; 19.13 → 49; 19.14 → 46, 49, 51 |
| 20. Permissions and Safe Changes | 20.1 → 9, 36, 51; 20.2 → 9, 36, 51; 20.3 → 9, 36, 51, 55; 20.4 → 36, 51, 55; 20.5 → 46, 51; 20.6 → 46, 51; 20.7 → 46, 51; 20.8 → 9, 36, 46, 51; 20.9 → 21, 36, 45; 20.10 → 5, 23, 36; 20.11 → 2, 5, 14, 21, 28, 32, 39; 20.12 → 59; 20.13 → 60 |
| 21. Audit and Data for Later Specs | 21.1 → 5, 10, 31, 52; 21.2 → 10, 22; 21.3 → 12, 21; 21.4 → 5; 21.5 → 5, 36; 21.6 → 5, 40; 21.7 → 44; 21.8 → 12, 44; 21.9 → 1, 6, 44; 21.10 → 37, 40, 61; 21.11 → 40; 21.12 → 22, 44; 21.13 → 5, 40 |
| 22. Deleting What Was Created by Mistake | 22.1 → 62; 22.2 → 62; 22.3 → 62; 22.4 → 63; 22.5 → 63; 22.6 → 62; 22.7 → 62; 22.8 → 62; 22.9 → 62; 22.10 → 63 |

**Total:** 269 of 269 criteria in 22 requirements are covered by at least one task.
