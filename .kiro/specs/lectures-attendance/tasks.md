# Implementation Plan

## Overview

This plan builds `lectures-attendance` (spec 5) from [requirements.md](requirements.md) and [design.md](design.md) in small ordered tasks. Each task ends with a working project that can be committed. "§6" is a section of the design, "AS 21" is task 21 of `academic-structure/tasks.md`.

**Already built, so no task here:** AS 1 to 14, and from design §15 the third parameter `lock` of `runChange`, `refused` (type `RefusedRecord`), the typed actor of `authorizeChange()` (`UserContext`) and `hebronNow()` with its tests.

**What can start now:** phases 1 to 7 need no unfinished task of `academic-structure`. Phase 4 (the saving form) can run beside phases 2 and 3.

| Phase | Model | Needs from `academic-structure` | Needs these phases |
|---|---|---|---|
| 1. Database and shared base | Opus | nothing | - |
| 2. The attendance list | Opus | nothing | 1 |
| 3. Changing lectures | Opus | nothing | 1, 2 |
| 4. Saving many values | Opus | nothing | task 3 (texts) |
| 5. Saving attendance | Opus | nothing | 2, 4 |
| 6. Page queries and views | Opus | nothing | 2, 5 |
| 7. Teacher and student pages | Sonnet | nothing | 5, 6 |
| 8. Admin pages | Sonnet | AS 15; task 25 also AS 16 | 3, 6, 7 |
| 9. Changes of students | Opus | AS 21 to 23, 28 to 31, 37 to 40 | 2, 3 |
| 10. Existing pages and navigation | Sonnet | AS 16, 19, 26, 27, 35, 48, 49, 50 | 7, 8 |
| 11. Security test | Opus, new | nothing more | 1 to 10 |
| 12. Seed and browser tests | Sonnet | AS 52 | 11 |
| 13. Final check | Opus and 👤 | nothing more | all |

**How each task runs**

1. Do one task, run its tests, show the real output, tick it off here. A subagent does one phase, one task after the other. Rules: `docs/agent-rules.md`.
2. A task is done only when `npm run check` passes. From phase 12 on, the end-to-end tests must pass too.
3. One local commit per finished task, named "Spec 5, task N: …". Nothing is pushed.
4. If the design or a requirement is wrong, correct it first and say so. Never weaken a test. Adding the new tables, columns or rows to an exact list in an old test is not weakening.
5. All Arabic texts are in `src/lib/i18n/messages/ar.ts`. A text that is not in the requirements goes into a `new` group and is listed for the owner.

**The prototype** was deleted with task 41; Git keeps it. "Prototype:" in a task below names the files that the task started from, and "Missing:" what they did not have.

**Tests:** integration tests run on a real PostgreSQL database whose name starts with `alakademia_test`, with their own `clock`. "Standard tests" of an operation: success; each error; each warning without a confirmation (nothing saved), with the right one and with an old one; exact audit entries; nothing saved when the audit entry fails; teachers, students and visitors refused through the action or route; the same request twice.

**Skills:** `supabase-postgres-best-practices` for tasks 1, 7, 8 and 17; `permission-review` for queries, actions and the route; `ui-ux-pro-max` before and `arabic-rtl-review` after each page or component.

**Marks:** 👤 **YOU** is a step for the project owner.

## Tasks

### Phase 1: Database and shared base

**Model:** Opus. **Design:** §2, §3, §5.3, §10, §11, §15. **Needs from AS:** nothing.

- [x] 1. Add the tables, constraints and triggers
  - Copy the schema of §2.1 with the new relation fields, and the raw SQL of §2.2 as a second migration. Never touch `alakademia_dev`; the project manager migrates it after the merge. Add the exception for `date` and `time` columns to `database.md`.
  - Prototype: `prisma/schema-fragment.prisma`, `prisma/migrations/20270201000000_lectures_attendance/`, `…000100_lectures_attendance_rules/`. Missing: the old schema test expects no `time` columns, 34 moments and no new tables; the scan for writes does not know the three tables
  - Files: `prisma/schema.prisma`, two new folders in `prisma/migrations/`, `.kiro/steering/database.md`, `tests/integration/schema.test.ts`, `tests/unit/academics/writes.test.ts`, `tests/integration/lectures/constraints.test.ts`
  - Tests: the exact catalog; `end_time` not after `start_time` and `24:00` refused; two scheduled lectures of one offering with the same day and start refused, also in parallel, allowed when one is cancelled; one `attendance` row per lecture and student; DELETE and TRUNCATE refused on 3 tables, UPDATE on `attendance_values`; `prisma migrate diff` finds no difference; a write to the 3 tables outside `src/lib/db/queries/` makes the scan fail
  - _Requirements: 2.4, 2.5, 4.12, 6.1, 6.9, 12.9_

- [x] 2. Add the time rules and the formats
  - `time.ts` of §3 and `weeklySlots`. Add `defaultPeriod(semester, today)` for 3.2. Put the type of "now" (the result of `hebronNow`) in `calendar.ts`, so `lib/academics` never imports `lib/lectures`. Add `formatDay`, `formatWeekday`, `formatSlot`.
  - Prototype: `src/lib/lectures/time.ts`, `index.ts`, `tests/clock.test.ts`. Missing: `defaultPeriod`, the formats
  - Files: `src/lib/lectures/time.ts`, `src/lib/lectures/index.ts`, `src/lib/academics/calendar.ts`, `src/lib/i18n/format.ts`, `tests/unit/lectures/time.test.ts`, `tests/unit/i18n/format.test.ts`
  - Tests: edges of 6.2 to 6.5 and 6.8; both nights of the clock change; a new clock rule moves a stored UTC moment but not a stored day and time; a lecture that starts when another ends is no overlap; weekly slots with 200 and 201, holidays, existing ones, wrong end, last date before first; the default period before, during and after a semester; formats give 0123 digits and ص / م, the same with another computer time zone
  - _Requirements: 1.3, 2.2, 3.2, 3.6, 3.7, 3.8, 6.2, 6.3, 6.4, 6.5, 6.8_

- [x] 3. Add the texts, the warning codes and the audit actions
  - `lecturesMessages` of §10 into `ar.ts`; W19 to W26 into `WarningParams`; `W24` into `AUTOMATIC_GOES_ON`; the eight actions of §11 into `AuditAction`. Add a function beside `warningText()` that gives the lines of dates of a warning. With one date the text holds it. With several the text keeps the subject, the teacher and the count, and the dates are a list below; W25 lists its subject and dates too.
  - Also add the new texts that §10 does not have: short warning names for the weekly preview, the title and question of each confirmation (cancel, mistake, restore), "كل المواد", "كل المعلمين", and the button that takes a refused lecture out.
  - Prototype: `src/lib/i18n/messages/lectures.ts`. Missing: all of the above except the texts
  - Files: `src/lib/i18n/messages/ar.ts`, `src/lib/i18n/warnings.ts`, `src/lib/academics/warnings.ts`, `src/lib/audit/index.ts`, `tests/unit/i18n/messages.test.ts`, `tests/unit/i18n/warnings.test.ts`, `tests/unit/academics/warnings.test.ts`
  - Tests: every quoted Arabic text of the requirements exists exactly; each warning with one and with several dates has no `{…}` left over; an automatic change goes on with W13 and W24 only; the same warning with other dates gives another fingerprint
  - _Requirements: 1.2, 1.5, 1.7, 12.1_

### Phase 2: The attendance list

**Model:** Opus. **Design:** §4. **Needs from AS:** nothing.

- [x] 4. Add the one definition of the attendance list
  - `withAttendanceList` of §4.1. The random comparison with a second implementation is task 30, because it needs the AS operations.
  - Prototype: `src/lib/db/queries/attendance-list.ts`, `tests/list.test.ts`. Missing: the tests create memberships, moves and results with AS operations; here they insert rows
  - Files: `src/lib/db/queries/attendance-list.ts`, `tests/integration/lectures/world.ts`, `tests/integration/lectures/list.test.ts`
  - Tests: each row of the table of §4.1: start day and last day; left and removed; transfer date; moved with the same offering, also saved late with an earlier date; a mistake between two classes; deactivation and reactivation; opened again; ended and started on one day; a single subject; a lecture that is not saved yet; `studentId` gives only that student
  - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9, 5.11_

### Phase 3: Changing lectures

**Model:** Opus. **Design:** §5, §6, §8.4, §11. Standard tests for each operation. **Needs from AS:** nothing (AS 12 and 14 are built).

- [x] 5. Add one lecture or many, with W19 to W23
  - `createLectures` and `createLecturesAction`.
  - Prototype: `createLectures` in `src/lib/lectures/lectures.ts`, `checks.ts`, `insertLectures`, `scheduledSlots` and `findClashes` in `src/lib/db/queries/lectures.ts`. Missing: `loadOfferings` belongs in the query file; the Server Action with its Zod schema (1 to 200, `lectures.timesRequired` for an empty field)
  - Files: `src/lib/lectures/checks.ts`, `src/lib/lectures/lectures.ts`, `src/lib/lectures/index.ts`, `src/lib/db/queries/lectures.ts`, `src/app/actions/lectures.ts`, `tests/unit/lectures/checks.test.ts`, `tests/integration/lectures/create.test.ts`
  - Tests: standard; each of W19 to W23, several at once, each text once with all dates; W22 only for open assignments to both, W23 only students on both lists; offerings without teacher, class or student, of an old and a future semester; equal starts inside the input and with a saved one; two equal requests at the same time save one; one failed entry saves no lecture
  - _Requirements: 1.3, 1.4, 1.5, 2.1, 2.3, 2.4, 2.5, 2.6, 2.7, 3.8, 3.9, 3.10, 11.1, 11.3, 12.1, 12.2, 12.3, 12.5, 12.6_

- [x] 6. Preview the weekly lectures
  - `previewWeekly`: reads only.
  - Prototype: `previewWeekly` and `findProblems`
  - Files: `src/lib/lectures/lectures.ts`, `src/lib/lectures/checks.ts`, `tests/integration/lectures/preview.test.ts`
  - Tests: each lecture has its codes; existing ones are listed apart; 198 lectures against a full schedule; the preview saves nothing; a preview that is old saves nothing wrong when sent to `createLectures`
  - _Requirements: 3.3, 3.4, 3.5, 3.7, 3.8, 12.7_

- [x] 7. Change, cancel, mark and restore lectures
  - `updateLectures`, `closeLectures`, `restoreLecture` with their actions. `Shown` also carries the status, so a lecture that was cancelled or restored after the page was opened gives the text of AS 20.10.
  - Prototype: the rest of `lectures.ts`, `lockLectures`, `setTimes`, `setStatus`, `recordedStudents`. Missing: the status in `Shown`; the actions; at most 200
  - Files: `src/lib/lectures/lectures.ts`, `src/lib/lectures/index.ts`, `src/lib/db/queries/lectures.ts`, `src/app/actions/lectures.ts`, `tests/integration/lectures/change.test.ts`
  - Tests: standard; W25 with the count, once per subject, attendance stays; a recorded lecture cannot move to the future; cancelled and mistake refuse new times; restore checks 2.5, gives no W20, brings the attendance back; several lectures of several offerings, all `refused` ones named and nothing saved; a cancelled one can become a mistake, not the other way round; a lecture changed meanwhile
  - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 4.9, 4.10, 11.1, 11.3, 11.5, 12.1, 12.2, 12.3, 12.5, 12.8_

- [x] 8. Add W24 and use it in the two AS operations that are built
  - `clashWarnings()`, one query for many people; one call in `addClassSubject` and `assignTeacher`. Its query goes to `queries/`.
  - Prototype: `src/lib/academics/lecture-clashes.ts`, the W24 test in `tests/lectures.test.ts`. Missing: it imports `Now` from `lib/lectures` (use the type in `calendar.ts`); the calls
  - Files: `src/lib/academics/lecture-clashes.ts`, `src/lib/db/queries/lectures.ts`, `src/lib/academics/structure.ts`, `tests/integration/lectures/clashes.test.ts`
  - Tests: two new offerings that clash are named once; only lectures that have not ended; cancelled and touching lectures are no clash; both operations stop, show it with their other warnings and save after the confirmation; one query for 100 students; the old AS tests still pass
  - _Requirements: 1.1, 1.2, 1.3, 1.6_

### Phase 4: Saving many values (also for `grades`)

**Model:** Opus. **Design:** §7.1, §7.3, §7.4. **Needs from AS:** nothing. No file of this phase knows attendance, lectures or students. Its tests use numbers or plain words as values.

- [x] 9. Add the two pure parts
  - `planBulk`, `reduce`, `unsaved`. Add an event that takes in rows which appear after the page was loaded, and give the saved value of a row, not only the choice.
  - Prototype: `src/lib/bulk-save/`, `tests/bulk.test.ts`. Missing: the new rows and the saved value
  - Files: `src/lib/bulk-save/plan.ts`, `state.ts`, `index.ts`, `tests/unit/bulk-save/plan.test.ts`, `state.test.ts`
  - Tests: each row of the table of §7.1; lost answer, then back to the old value; a choice made during a request; random stories of two pages (5,000): never "saved" without being saved, never another value overwritten without a conflict; values as numbers and as strings
  - _Requirements: 7.11, 7.13, 7.14, 7.15_

- [x] 10. Add the origin check and the route helpers
  - One shared origin function for this spec and `books-library`: `hasOwnOrigin(headers: Headers)` in `src/lib/security/origin.ts`. If the books spec built it already, use it and do not add `isSameOrigin`.
  - Prototype: `src/lib/http/save-route.ts`, `tests/http.test.ts`; `books-library/prototype/src/lib/security/origin.ts`. Missing: `isSameOrigin` is replaced
  - Files: `src/lib/security/origin.ts`, `src/lib/security/index.ts`, `src/lib/http/save-route.ts`, `tests/unit/security/origin.test.ts`, `tests/unit/http/save-route.test.ts`
  - Tests: own, foreign, missing and broken origin, forwarded host; wrong content type, no length, more than 256 KB, broken JSON, extra fields; status 403 only for `auth.actionForbidden`; `no-store`
  - _Requirements: 11.10_

- [x] 11. Add the hook and `post()`
  - Prototype: `src/components/bulk-save/use-bulk-save.ts`, `post.ts`. Missing: `post()` must give null for every 5xx, also with JSON; the hook must expose the saved value and take new rows
  - Files: `src/components/bulk-save/use-bulk-save.ts`, `post.ts`, `tests/unit/components/bulk-save.test.tsx`
  - Tests: a second tap before the next render sends once; no "saved" after offline, 20 seconds, 5xx or a broken answer; the choices stay; warnings, "back", take out one row, confirm; a redirect opens `/login?expired=1`
  - _Requirements: 7.7, 7.9, 7.10, 7.11, 11.8_

- [x] 12. Add the leave guard
  - Prototype: `use-leave-guard.ts`
  - Files: `src/components/bulk-save/use-leave-guard.ts`, `tests/unit/components/leave-guard.test.tsx`
  - Tests: reload, a link, a form such as logout and the back button ask; a link with a modifier key or `target` does not; nothing asks without unsaved choices; listeners are removed
  - _Requirements: 7.12_

- [x] 13. Add the bar that stays on the screen
  - `bottom` comes from the CSS variable `--bottom-nav-height` in `globals.css`, 0 without a navigation at the bottom.
  - Prototype: `SaveBar.tsx`. Missing: the variable
  - Files: `src/components/bulk-save/SaveBar.tsx`, `src/app/globals.css`, `tests/unit/components/save-bar.test.tsx`
  - Tests: totals, messages in a `role="status"` area, pending text "جارٍ التنفيذ…", long messages scroll
  - _Requirements: 7.6, 7.9_

### Phase 5: Saving attendance

**Model:** Opus. **Design:** §6, §7.2, §7.3, §9, §11. **Needs from AS:** nothing.

- [x] 14. Save the choices of one lecture
  - `saveAttendance` with `lockForRecording`, `loadRecordable`, `saveValues`. No global lock.
  - Prototype: `src/lib/lectures/attendance.ts`, `src/lib/db/queries/attendance.ts`, `tests/saving.test.ts`. Missing: `recordChange`; leaving is made by rows, not by `endMembership`
  - Files: those two, `src/lib/lectures/index.ts`, `tests/integration/lectures/saving.test.ts`
  - Tests: standard; before the start; teacher after the day, admin at any time, a past semester and an offering without a teacher; time of arrival decides; other teacher's records can be changed; back to "not recorded"; moved, cancelled and mistake; conflict, then save again; students not on the list are only counted; W26 per student and only for admin; one entry per student with the class, none when unchanged; every value in the history; the answer has only students of the page; the permission is answered before any time rule
  - _Requirements: 1.2, 5.10, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 7.7, 7.11, 7.13, 7.14, 7.15, 7.16, 11.2, 11.3, 11.5, 11.6, 11.7, 11.9, 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.9_

- [x] 15. Add the route and let the scan accept it
  - `POST /api/lectures/[id]/attendance` of §7.3. The scan test refuses `authorizeChange` in routes today. Accept exactly this start: optional `const arrivedAt = new Date()`, optional `if (!hasOwnOrigin(request.headers)) return forbidden()`, `authorizeChange`, `if (!ctx) return forbidden()`. Pages stay refused. Every route that changes data must call `hasOwnOrigin`. Keep it usable for `books-library`.
  - Prototype: `src/app/api/lectures/[id]/attendance/route.ts`. Missing: the scan
  - Files: that route, `tests/unit/auth/authorization-coverage.test.ts`, `tests/integration/lectures/route.test.ts`
  - Tests: foreign and missing origin, no session, ended session, deactivated, student, other teacher, claimed role in the body, wrong ID, text that is no UUID, other content type, extra fields, same student twice, 300 KB; a teacher whose assignment just ended; the full response has no other data; the scan refuses a route without the origin check or without the stop
  - _Requirements: 6.5, 11.2, 11.3, 11.5, 11.6, 11.8, 11.10, 12.7_

- [x] 16. Test saving at the same time
  - Prototype: the parallel tests in `saving.test.ts`
  - Files: `tests/integration/lectures/parallel.test.ts`
  - Tests, 30 rounds each: two people save different students; the same students, one wins and the other is asked; save against move, cancel and mistake, never both; save against deactivation of a student and of the teacher, and against the end of the assignment; no deadlock; 60 lectures at once while 190 lectures are added. The rounds against leaving and transfer are in task 30
  - _Requirements: 7.13, 7.14, 7.16, 11.6, 12.9_

### Phase 6: Page queries and views

**Model:** Opus. **Design:** §4.2, §4.3, §8, §9. The permission is part of each query. **Needs from AS:** nothing.

- [x] 17. Add the lists of lectures, the states and the missing attendance
  - Prototype: `lecturePage`, `countMissing` in `src/lib/db/queries/lecture-pages.ts`, `tests/pages.test.ts`, `tests/speed.test.ts`. Missing: the conditions for period, class, subject, teacher and state; a page number after the last page
  - Files: `src/lib/db/queries/lecture-pages.ts`, `tests/integration/lectures/pages-queries.test.ts`, `tests/integration/lectures/speed.test.ts`
  - Tests: each of the 7 states; each filter and all together; newest first; 20 per page with and without a state filter; "outside the semester" after a change of dates, and no lecture changes; teacher sections today, next, past; `taughtBy` hides mistakes, foreign offerings and ended assignments; lectures from before the assignment; speed of §4.4 with limits that are safe on a busy computer
  - _Requirements: 4.11, 8.1, 8.2, 8.3, 8.8, 9.1, 9.6, 11.4, 11.5, 11.7_

- [x] 18. Add the totals, the student lists and the admin data
  - Also the query that §8.1 needs and the prototype does not have: the numbers per enrollment of one student, and the lectures of one enrollment in pages of 20.
  - Prototype: `countsByStudent`, `studentLectures`, `studentInOffering`, `attendanceForAdmin`, `savedValues`
  - Files: `src/lib/db/queries/lecture-pages.ts`, `tests/integration/lectures/totals-queries.test.ts`
  - Tests: only started lectures that take place count; next and ended lists; 10.6 with a lecture added before and after the last day; a recorded lecture stays visible; hidden by mistake; repeats apart; totals of the whole subject on page 2; earlier attendance after a transfer to the same subject; admin sees what 5.7 hides, per enrollment; all saved values with name and time
  - _Requirements: 5.7, 5.11, 8.5, 8.6, 8.7, 8.8, 9.5, 10.1, 10.2, 10.3, 10.4, 10.6, 10.7, 10.8_

- [x] 19. Add the views for teachers and students
  - `views.ts` returns only the fields of the table in §9. The prototype has no `views.ts`.
  - Files: `src/lib/lectures/views.ts`, `src/lib/lectures/index.ts`, `tests/integration/lectures/views.test.ts`
  - Tests: the exact keys of each view; no `listed`, lecture ID for a student, state or number of students for a student, no names of others, no who or when; a wrong ID, a foreign one and a mistake give the same answer; the student comes only from the session, and a foreign `class` or `offering` gives an empty list
  - _Requirements: 5.6, 9.4, 9.7, 10.8, 10.9, 11.4, 11.5, 11.10_

### Phase 7: Teacher and student pages

**Model:** Sonnet. **Design:** §7.5, §8.2, §8.3, §8.5. Every page: first `requireAuth()` and `requireRole()`, 360px, an empty text, only what `views.ts` gives, opening it changes nothing. **Needs from AS:** nothing.

- [x] 20. Build the recording form and the teacher's lecture page
  - Prototype: `src/components/lectures/AttendanceForm.tsx`. Missing: the list to read before the start and after the day; "لا يوجد طلاب في هذه المحاضرة"; the project's `Input` and `Select`; the admin parts (task 23); a second tap on every row is there, but it is not tested
  - Files: `src/components/lectures/AttendanceForm.tsx`, `src/app/teacher/lectures/[id]/page.tsx`, `tests/unit/components/attendance-form.test.tsx`, `tests/integration/lectures/pages-teacher.test.ts`
  - Tests: sorted by name with class; "تحديد الباقين حاضرين" only on shown rows without a status; 40 students, 3 absent: 5 taps; second tap clears; search and class filter keep choices; totals; saved text with the number without a status and the number not saved; conflict with names; choices stay after "day ended"; each button has the student's name, status is text; 44px targets
  - _Requirements: 5.12, 6.2, 6.4, 6.6, 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 7.10, 7.14, 7.15, 7.17, 9.4_

- [x] 21. Build "محاضراتي" of the teacher
  - `LectureCard` is used by all roles. Link from the teacher dashboard.
  - Files: `src/app/teacher/lectures/page.tsx`, `src/components/lectures/LectureCard.tsx`, `src/app/teacher/dashboard/page.tsx`, `tests/integration/lectures/pages-teacher.test.ts`
  - Tests: today, next, past with their own pages; the button on started lectures of today that are not cancelled; "سجّل الحضور قبل نهاية اليوم"; cancelled shows "ملغاة" and no list; the text of AS 19.2; empty text; no other teacher's lectures
  - _Requirements: 4.4, 4.7, 9.1, 9.2, 9.3, 9.6, 9.7, 9.8_

- [x] 22. Build the two pages of the student
  - Link from the student dashboard.
  - Files: `src/app/student/lectures/page.tsx`, `src/app/student/attendance/page.tsx`, `src/app/student/dashboard/page.tsx`, `tests/integration/lectures/pages-student.test.ts`
  - Tests: "اليوم", "ملغاة"; a status recorded during the lecture is shown at once; groups by class and subject, newest year first, title repeated on the next page; totals; empty texts; the page source has no other student, lecture ID or recorder
  - _Requirements: 4.4, 4.5, 10.1, 10.2, 10.3, 10.4, 10.7, 10.8, 10.9, 10.10_

### Phase 8: Admin pages

**Model:** Sonnet. **Design:** §5.2, §8.1, and the page rules of phase 7. **Needs from AS:** AS 15 (warning dialog, `useChange`); task 25 also AS 16.

- [x] 23. Build the lecture page of admin
  - The recording form with the second list and the dialog of W26, the actions cancel, mistake and "تراجع" with `ConfirmDialog`, the history and the hidden attendance. The warning dialog shows the date lines of task 3.
  - Files: `src/app/admin/lectures/[id]/page.tsx`, `src/components/lectures/AttendanceForm.tsx`, `src/components/academics/WarningDialog.tsx`, `tests/unit/components/attendance-form.test.tsx`, `tests/integration/lectures/pages-admin.test.ts`
  - Tests: a saved student of the second list moves up, and down again when cleared; W26 lets admin take a student out; new rows after a reload do not break the form; no buttons on cancelled and mistake; history newest first; "أُضيف بالخطأ" mark; a wrong ID is "الصفحة غير موجودة"
  - _Requirements: 1.1, 4.4, 4.5, 4.6, 4.7, 4.8, 5.7, 5.10, 6.7, 8.6, 8.9_

- [x] 24. Build the pages to add and to change one lecture
  - Files: `src/app/admin/offerings/[id]/lectures/add/page.tsx`, `src/app/admin/lectures/[id]/edit/page.tsx`, `src/components/lectures/LectureForm.tsx`, `tests/unit/components/lecture-form.test.tsx`, `tests/integration/lectures/pages-admin.test.ts`
  - Tests: only date, start and end; each error beside the form; warnings, "رجوع" keeps the values, "متابعة" saves; a double click saves one; a cancelled lecture has no edit page
  - _Requirements: 1.1, 2.1, 2.3, 2.4, 2.5, 2.6, 4.1, 4.2, 4.3_

- [x] 25. Build "المحاضرات", the missing list and the number
  - Add the links to the admin dashboard; load the number inside `<Suspense>`.
  - Files: `src/app/admin/lectures/page.tsx`, `src/app/admin/lectures/missing/page.tsx`, `src/app/admin/dashboard/page.tsx`, `src/components/lectures/LectureCard.tsx`, `tests/integration/lectures/pages-admin.test.ts`
  - Tests: today by default, both dates empty shows all; wrong URL values are ignored; all fields and states of 8.2; "خارج تواريخ الفصل"; the text of 8.4; the number equals the list; 20 per page; empty text
  - _Requirements: 4.11, 8.1, 8.2, 8.3, 8.4, 8.8_

- [x] 26. Add the selection of several lectures
  - Files: `src/components/lectures/LectureSelection.tsx`, `src/app/admin/lectures/page.tsx`, `tests/unit/components/lecture-selection.test.tsx`
  - Tests: new times, cancel, mistake; only the shown page; a change of page or filter empties it; refused lectures are marked with the reason and can be taken out
  - _Requirements: 4.9, 4.10_

- [x] 27. Build the weekly preview
  - Period and times are in the URL.
  - Files: `src/app/admin/offerings/[id]/lectures/weekly/page.tsx`, `src/components/lectures/WeeklyPreview.tsx`, `tests/unit/components/weekly-preview.test.tsx`, `tests/integration/lectures/pages-weekly.test.ts`
  - Tests: several weekly times; the filled-in period; weekday, date, times, total and warning names; untick a holiday; "موجودة بالفعل" without a box; more than 200 and nothing new show only their text; wrong URL values; the preview saves nothing
  - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 12.7_

### Phase 9: Changes of students

**Model:** Opus. **Design:** §5.3, §11, §15. **Needs from AS:** the tasks named in each task.

- [x] 28. Call W24 in the other operations of AS (needs AS 21, 23, 28 to 31, 38 to 40)
  - One `clashWarnings()` call in `addStudents`, `transferStudent`, `placeStudent`, `placeStudents`, `enrollInSubject`, `replaceSubject`, `undoMembership`, `undoEnrollment`, `withdrawYearResult`. Every write to `enrollment_moves` sets `created_at` to `c.now` (D10). Each operation can be done as soon as its AS task is built.
  - Files: `src/lib/academics/main-membership.ts`, `single-subjects.ts`, `corrections.ts`, `year-results.ts`, `src/lib/db/queries/academic-changes.ts`, `tests/integration/lectures/clashes-operations.test.ts`
  - Tests: each operation with a clash stops and saves after the confirmation, one dialog; an automatic placement and result go on; the statement count does not grow with the students; `created_at` of a move is the time of the change
  - _Requirements: 1.1, 1.6, 1.7_

- [x] 29. Report recorded attendance to AS (needs AS 22)
  - The query of §11 in `hasAcademicRecords`.
  - Prototype: `src/lib/academics/later-specs.ts`
  - Files: `src/lib/academics/later-specs.ts`, `src/lib/db/queries/academic-changes.ts`, `tests/integration/lectures/records.test.ts`
  - Tests: W16 appears, also from a cancelled lecture; not for a cleared status or another class
  - _Requirements: 12.10_

- [x] 30. Test the list with random actions (needs AS 21 to 23, 28 to 30, 37)
  - Prototype: `tests/random-lists.test.ts`, `tests/reference.ts`
  - Files: `tests/integration/lectures/reference.ts`, `random-lists.test.ts`, `list.test.ts`, `parallel.test.ts`
  - Tests: 4 seeds by default, the number can be set; equal to the second implementation; the cases of task 4 again with real operations; 30 rounds of saving against leaving and transfer: a recorded status stays
  - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.7, 5.9, 5.11_

### Phase 10: Existing pages and navigation

**Model:** Sonnet. **Design:** §8. **Needs from AS:** named in each task.

- [x] 31. Add lectures to the two offering pages (needs AS 19 and 48)
  - Also the page of one student for the teacher.
  - Files: `src/app/admin/offerings/[id]/page.tsx`, `src/app/teacher/offerings/[id]/page.tsx`, `src/components/academics/OfferingStudents.tsx`, `src/app/teacher/offerings/[id]/students/[studentId]/attendance/page.tsx`, `src/lib/lectures/views.ts`, `tests/integration/lectures/pages-offering.test.ts`
  - Tests: lectures in pages of 20 and links to add one or weekly; three numbers beside each student; the teacher sees one student's statuses in this offering only; a student who is not shown, a foreign and a wrong ID give the same answer
  - _Requirements: 3.1, 8.5, 9.5, 9.7, 9.8, 11.4, 11.7_

- [x] 32. Add attendance to the academic record (needs AS 26, 27, 35)
  - Files: `src/app/admin/students/[id]/page.tsx`, `src/components/academics/AcademicRecord.tsx`, `src/app/admin/students/[id]/attendance/page.tsx`, `tests/integration/lectures/pages-record.test.ts`
  - Tests: numbers for every enrollment, also ended and "أُضيف بالخطأ"; the list in pages of 20; a foreign `enrollment` shows nothing
  - _Requirements: 5.11, 8.7_

- [x] 33. Link the subjects of the student's class page (needs AS 49)
  - Files: `src/app/student/classes/[id]/page.tsx`, `tests/integration/lectures/pages-student.test.ts`
  - Tests: current and past classes with every label; the link shows only this class and subject
  - _Requirements: 10.5_

- [x] 34. Add the navigation links (needs AS 16, 48, 49, 50)
  - Teacher: الرئيسية، محاضراتي، مقرراتي. Student: الرئيسية، محاضراتي، صفوفي، موادي الحالية. Check that `--bottom-nav-height` of task 13 still fits.
  - Files: `src/components/layout/Navigation.tsx`, `src/app/layout.tsx`, `src/app/globals.css`, `tests/unit/layout/navigation.test.tsx`
  - Tests: links per role; the open page is marked; the save bar is above the navigation at 360px (checked in a real browser); no horizontal scrolling with four links
  - _Requirements: 7.6, 8.1, 9.1, 10.1_

### Phase 11: Security test

**Model:** Opus, a new subagent that wrote none of this code.

- [x] 35. Try to break phases 1 to 10
  - Use `permission-review`. Call each action and the route as teacher, student, visitor and deactivated account, with other and unknown IDs, extra fields, wrong confirmations, `automatic`, and at the same time. Read every query for data that leaves the server. Change the clock of the request. Look for attendance used in grades.
  - Files: fixes with a test for each problem, `tests/integration/lectures/permission-matrix.test.ts`, `tests/unit/lectures/boundaries.test.ts`, `tests/integration/lectures/built-attacks.test.ts` (real requests; needs `npm run build`)
  - Tests: every page, action and the route of this spec against the table of §9; a new one without a row makes the test fail; full responses, not only visible text; no phone, ID number or HMAC in entries and logs; no write to the 3 tables outside `queries/`; `lib/grades` imports neither the list nor `lib/lectures`; `lib/academics` does not import `lib/lectures`
  - _Requirements: 6.10, 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8, 11.9, 11.10, 12.6, 12.7_

### Phase 12: Seed and browser tests

**Model:** Sonnet. **Design:** §12. 360×640 and 1280×720, own test database, dates relative to the real date. **Needs from AS:** AS 52.

- [x] 36. Extend the development seed
  - Lectures of the last weeks, today and next weeks for two offerings. Use the operations, not inserts.
  - Files: `scripts/dev-seed/lectures.ts`, `tests/integration/seed-dev-data.test.ts`
  - Tests: all three statuses, one cancelled, one mistake, one with missing attendance; twice does not duplicate; refuses production
  - _Requirements: 12.11_

- [x] 37. Test the recording page in the browser
  - Files: `tests/e2e/attendance.spec.ts`, `tests/e2e/lecture-checks.ts`, `tests/e2e/db.ts`
  - Tests: teacher records 40 students in 5 taps; offline; lost answer and second try; 20 seconds without an answer; two fast taps; two people; leaving by link, back button and logout; an ended session; the bar is visible at every scroll position
  - _Requirements: 7.3, 7.6, 7.9, 7.10, 7.11, 7.12, 7.14, 11.8_

- [x] 38. Test the admin and student work in the browser
  - Files: `tests/e2e/lectures.spec.ts`, `tests/e2e/permissions.spec.ts`, `tests/e2e/accessibility.spec.ts`
  - Tests: weekly lectures with a holiday taken out; warnings with a list of dates; select and cancel; restore; student sees the lecture, the status and "ملغاة"; every page for every role; no horizontal scrolling, 44px targets, keyboard and contrast
  - _Requirements: 3.3, 3.9, 4.9, 7.17, 10.8, 11.4_

### Phase 13: Final check

**Model:** Opus for tasks 40 and 41, a new subagent.

- [ ] 39. 👤 **YOU**: Test on your phones, and read the new Arabic texts
  - **One session for all phone tests:** `docs/phone-test.md`, steps 10–11, 30–34, 37 and 57. It covers this task.
  - Do these steps. Use an Android phone and an iPhone. The Mac and the phones must be on the same Wi-Fi at home.
    1. Open Terminal on the Mac. Run:

       ```bash
       cd "/Users/mohammadsbetany/GitHub Projects/Alakademia-Al3lmeya"
       npm run seed:dev
       export PHONE_HOST=$(ipconfig getifaddr en0)
       echo "Open on the phone: http://$PHONE_HOST:3000/login"
       npm run dev -- -H 0.0.0.0
       ```

    2. On the phone, open the address from the screen. Log in with a test admin. The test numbers are printed by `seed:dev`.
    3. Open a subject. Add weekly lectures. Remove one day. Save.
    4. Add one lecture for today that has started. Log out.
    5. Log in as the test teacher. Open "محاضراتي". Press "تسجيل الحضور".
    6. Press "تحديد الباقين حاضرين". Mark one student "غائب". Press "حفظ الحضور". You must see "تم حفظ الحضور".
    7. Change one student. Turn on flight mode. Press "حفظ الحضور". After a short time you must see that it was not saved. Your choice must still be there. Turn flight mode off and save again.
    8. Change one student and press the back button of the phone. Write down if the phone asks you first. (An old iPhone may not ask.)
    9. Scroll down the list. The save button must stay on the screen and must not be behind the menu.
    10. Log in as the test student. Look at "محاضراتي" and "سجل الحضور".
    11. Open design.md, section 10. Read the texts in the groups `new` and the text `notScheduled`, and the texts added in task 3. Change the words you do not like and tell Claude.
    12. On the Mac, press Control + C to stop the server.
  - Files: none
  - Check: Arabic text goes right to left, the date and time boxes work, buttons are easy to press
  - _Requirements: 7.3, 7.10, 7.12, 7.17, 10.3_

- [x] 40. Check every requirement
  - Run `npm run check`, all end-to-end tests and task 30 with 40 seeds. Go through all 123 criteria and show the test or file that proves each. Check the pages of §8 and the files of §1. Report anything missing instead of marking it done.
  - Files: `.kiro/specs/lectures-attendance/tasks.md`, plus fixes if a check fails
  - Tests: all unit, integration and end-to-end tests, and the production build
  - _Requirements: all_

- [x] 41. Delete the prototype and update the documents
  - Last task. First check that nothing outside the folder uses it and that each of its tests has an equal test in the project. Git keeps the old files.
  - Files: `.kiro/specs/lectures-attendance/prototype/` (deleted), `.kiro/specs/lectures-attendance/design.md`, `docs/progress.md` (by the project manager)
  - Tests: `npm run check` passes without the folder; no file mentions it any more, except this plan
  - _Requirements: none, cleaning up_

## Later work (2026-12-28)

Work after the plan above, by branches that the project manager reviewed and merged. Each line names the criteria or the design section that describe it. No numbers, so a later task keeps its own.

- [x] `lane/desktop-ideas`, idea 11: sheets to print for an offering. _Requirements: 8.10, 9.9; design §8.1, §9_
- [x] `lane/brief-check`: a student who left the class after the semester sees no later lectures. _Requirements: 5.3, 10.6_
- [x] `lane/time-edges`: attendance that waited for another change is saved with the time after the wait (`readClock()`). _Requirements: 6.5; design §3 ("Server time"); `academic-structure` design §6.1, rule 6_
- [x] `lane/big-data`: the missing attendance with four years of data: `maybeIncomplete()` and the index `attendance_recorded`. _Design: §2.2, §4.3_
- [x] `lane/look`, `lane/small-ux`, `lane/a11y`: the attendance bar above the links, the filters at 200% text, own names for links with the same words. _`foundation-auth` design, "Shared UI Parts"_
- [x] `lane/arabic-words`: the words that the owner chose, `docs/arabic-wording-questions.md`, questions 2, 9, 17, 18. _Design: the messages_

## Requirements Coverage

Each entry shows a criterion and the tasks that build or test it. Task 40 checks all of them again and is not counted here. The table was written by a script from the tasks above.

| Requirement | Criterion → tasks |
|---|---|
| 1. Warnings for Lectures | 1.1 → 8, 23, 24, 28; 1.2 → 3, 8, 14; 1.3 → 2, 5, 8; 1.4 → 5; 1.5 → 3, 5; 1.6 → 8, 28; 1.7 → 3, 28 |
| 2. Adding One Lecture | 2.1 → 5, 24; 2.2 → 2; 2.3 → 5, 24; 2.4 → 1, 5, 24; 2.5 → 1, 5, 24; 2.6 → 5, 24; 2.7 → 5 |
| 3. Adding Weekly Lectures | 3.1 → 27, 31; 3.2 → 2, 27; 3.3 → 6, 27, 38; 3.4 → 6, 27; 3.5 → 6, 27; 3.6 → 2, 27; 3.7 → 2, 6, 27; 3.8 → 2, 5, 6, 27; 3.9 → 5, 27, 38; 3.10 → 5 |
| 4. Changing, Cancelling and Restoring Lectures | 4.1 → 7, 24; 4.2 → 7, 24; 4.3 → 7, 24; 4.4 → 7, 21, 22, 23; 4.5 → 7, 22, 23; 4.6 → 7, 23; 4.7 → 7, 21, 23; 4.8 → 7, 23; 4.9 → 7, 26, 38; 4.10 → 7, 26; 4.11 → 17, 25; 4.12 → 1 |
| 5. Who Is on the Attendance List | 5.1 → 4, 30; 5.2 → 4, 30; 5.3 → 4, 30; 5.4 → 4, 30; 5.5 → 4; 5.6 → 4, 19; 5.7 → 4, 18, 23, 30; 5.8 → 4; 5.9 → 4, 30; 5.10 → 14, 23; 5.11 → 4, 18, 30, 32; 5.12 → 20 |
| 6. Who Records Attendance and When | 6.1 → 1, 14; 6.2 → 2, 14, 20; 6.3 → 2, 14; 6.4 → 2, 14, 20; 6.5 → 2, 14, 15; 6.6 → 14, 20; 6.7 → 14, 23; 6.8 → 2, 14; 6.9 → 1, 14; 6.10 → 35 |
| 7. Recording Page | 7.1 → 20; 7.2 → 20; 7.3 → 20, 37, 39; 7.4 → 20; 7.5 → 20; 7.6 → 13, 20, 34, 37; 7.7 → 11, 14, 20; 7.8 → 20; 7.9 → 11, 13, 37; 7.10 → 11, 20, 37, 39; 7.11 → 9, 11, 14, 37; 7.12 → 12, 37, 39; 7.13 → 9, 14, 16; 7.14 → 9, 14, 16, 20, 37; 7.15 → 9, 14, 20; 7.16 → 14, 16; 7.17 → 20, 38, 39 |
| 8. Admin Pages | 8.1 → 17, 25, 34; 8.2 → 17, 25; 8.3 → 17, 25; 8.4 → 25; 8.5 → 18, 31; 8.6 → 18, 23; 8.7 → 18, 32; 8.8 → 17, 18, 25; 8.9 → 23 |
| 9. Teacher Pages | 9.1 → 17, 21, 34; 9.2 → 21; 9.3 → 21; 9.4 → 19, 20; 9.5 → 18, 31; 9.6 → 17, 21; 9.7 → 19, 21, 31; 9.8 → 21, 31 |
| 10. Student Pages | 10.1 → 18, 22, 34; 10.2 → 18, 22; 10.3 → 18, 22, 39; 10.4 → 18, 22; 10.5 → 33; 10.6 → 18; 10.7 → 18, 22; 10.8 → 18, 19, 22, 38; 10.9 → 19, 22; 10.10 → 22 |
| 11. Permissions | 11.1 → 5, 7, 35; 11.2 → 14, 15, 35; 11.3 → 5, 7, 14, 15, 35; 11.4 → 17, 19, 31, 35, 38; 11.5 → 7, 14, 15, 17, 19, 35; 11.6 → 14, 15, 16, 35; 11.7 → 14, 17, 31, 35; 11.8 → 11, 15, 35, 37; 11.9 → 14, 35; 11.10 → 10, 15, 19, 35 |
| 12. Audit, Safe Changes and Later Specs | 12.1 → 3, 5, 7, 14; 12.2 → 5, 7, 14; 12.3 → 5, 7, 14; 12.4 → 14; 12.5 → 5, 7, 14; 12.6 → 5, 14, 35; 12.7 → 6, 15, 27, 35; 12.8 → 7; 12.9 → 1, 14, 16; 12.10 → 29; 12.11 → 36 |

**Total:** 123 of 123 criteria in 12 requirements are covered by at least one task.
