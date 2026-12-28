# Requirements Document

**Status:** approved, 2026-12-26. The project owner decided the points under "Decisions".

## Introduction

This specification covers the lectures of الأكاديمية العلمية للعلوم الشرعية: admin schedules lecture dates and times for each offering, teachers record who was present, late or absent, and admin, teachers and students see the lectures and the attendance that belong to them.

It builds on `foundation-auth` (sessions, permission checks, audit log, confirmation dialogs, message keys) and `academic-structure` (offerings, classes, enrollments, assignments, warnings).

**References:** "FA 14.16" is criterion 14.16 of `foundation-auth`, and "AS 1.1" is criterion 1.1 of `academic-structure`. W1 to W18 and W55 are the warnings of AS 1.2. A number without letters is in this document.

**Not in this spec**

- Recitations, activities and grades. Attendance never affects them.
- Notifications and reminders. The site never sends messages, so students and teachers see a changed or cancelled lecture only on their pages.
- Live video, statuses other than present, late and absent (the owner added late on 2026-12-28), and printed or exported attendance reports.

## Glossary

| Term | Arabic in the UI | Definition |
|------|------------------|------------|
| Lecture | المحاضرة | One session of one offering, with a date, a start time and an end time |
| Lecture day | يوم المحاضرة | The date of the lecture, from its beginning to its end in Asia/Hebron |
| Weekly lectures | محاضرات أسبوعية | Many lectures created in one action from weekdays, times and a period |
| Cancelled | ملغاة | The lecture does not take place. Teachers and students still see it with this word |
| Lecture added by mistake | أُضيفت بالخطأ | The lecture should not be in the schedule. Only admin sees it |
| Attendance list | قائمة الحضور | The students who belong to one lecture (Requirement 5) |
| Status | الحضور | حاضر (present), متأخر (came late), غائب (absent) or لم يُسجَّل (not recorded yet) |
| Recorded attendance | - | The status حاضر, متأخر or غائب |
| Overlap | تعارض | Each of two lectures starts before the other one ends |
| Offering, enrollment, assignment, ended early, main and subject-only membership | see `academic-structure` | Same meaning as in that spec |

## Requirements

### Requirement 1: Warnings for Lectures

**User Story:** As an admin, I need a warning when a lecture time looks wrong, and the choice to continue, so that I notice mistakes but am never blocked.

#### Acceptance Criteria

1.1 WHEN an admin action meets a situation of the table in 1.2, THE system SHALL show the warning with the dialog and rules of AS 1.1, AS 1.3 to AS 1.10 and AS 1.12

1.2 THE system SHALL use these warnings and texts:

| Code | Situation | Text |
|------|-----------|------|
| W19 | A lecture is outside the dates of its semester | موعد المحاضرة خارج تواريخ الفصل الدراسي: [date]. |
| W20 | The start time of a new or moved lecture has passed | هذا الموعد مضى: [date]، [time]. |
| W21 | The lecture overlaps another lecture of the same offering | للمقرر محاضرة أخرى في هذا الوقت: [date]، [time]. |
| W22 | The lecture overlaps a lecture of another offering with the same teacher | لدى المعلم [teacher] محاضرة أخرى في هذا الوقت: [subject]، [date]، [time]. |
| W23 | The lecture overlaps a lecture of another offering with the same students | لدى بعض الطلاب محاضرة أخرى في هذا الوقت: [subject]، [date]، [time]. عدد الطلاب: [count]. |
| W24 | A student is enrolled in, or a teacher is assigned to, an offering whose lectures overlap their other lectures | محاضرات [subject] تتعارض مع محاضرات [other subject]. عدد المحاضرات: [count]. |
| W25 | A lecture with recorded attendance is changed, cancelled or marked "أُضيفت بالخطأ" | سُجّل حضور هذه المحاضرة. عدد الطلاب: [count]. |
| W26 | Admin records attendance for a student who is not on the attendance list | لم يكن الطالب مسجلًا في المقرر في تاريخ المحاضرة. |

1.3 THE system SHALL NOT count as an overlap a lecture that starts exactly when another one ends, or a lecture that is cancelled or marked "أُضيفت بالخطأ"

1.4 THE system SHALL check W22 for teachers with an open assignment to both offerings, and W23 for students on the attendance lists of both lectures

1.5 WHEN one action concerns several lectures, THE system SHALL show each warning text once for the same teacher or subject, with all its dates; W24 SHALL show only the number of lectures

1.6 WHEN an admin action of `academic-structure` creates, reopens or moves an enrollment, or creates an assignment, THE system SHALL check W24 for lectures that have not ended, and show it in the same dialog as the other warnings

1.7 WHEN an automatic change (AS 1.11) meets W24, THE system SHALL still make the change

### Requirement 2: Adding One Lecture

**User Story:** As an admin, I need to add a lecture to an offering so that its teachers and students know when it takes place.

#### Acceptance Criteria

2.1 WHEN admin chooses "إضافة محاضرة" on an offering, THE system SHALL ask for the date, the start time and the end time, and for nothing else

2.2 THE system SHALL read the entered times as Asia/Hebron times, and show the same times also after the clocks change to summer or winter time

2.3 WHEN one of the three values is missing, THE system SHALL reject the request with error message "التاريخ ووقت البداية ووقت النهاية مطلوبة"

2.4 WHEN the end time is not after the start time on the same date, THE system SHALL reject the request with error message "وقت النهاية يجب أن يكون بعد وقت البداية"

2.5 WHEN the offering already has a lecture with the same date and start time that is not cancelled or marked "أُضيفت بالخطأ", THE system SHALL reject the request with error message "توجد محاضرة لهذا المقرر في الموعد نفسه", also when two requests arrive at the same time

2.6 WHEN the lecture meets a situation of W19 to W23, THE system SHALL show the matching warnings

2.7 THE system SHALL allow lectures for an offering without a teacher, class or student, and for an offering of any semester

### Requirement 3: Adding Weekly Lectures

**User Story:** As an admin, I need to create the lectures of a whole semester at once so that I do not enter each date by hand.

#### Acceptance Criteria

3.1 WHEN admin chooses "إضافة محاضرات أسبوعية" on an offering, THE system SHALL ask for one or more weekly times (weekday, start time, end time) and for the first and last date of the period

3.2 THE system SHALL fill in the dates of the semester as the period, or today as the first date when the semester has started and not ended, and admin can change both dates

3.3 WHEN admin continues, THE system SHALL show all lectures that will be created, with weekday, date, times and their total number, and save nothing yet

3.4 THE system SHALL mark in this preview every lecture that meets W19 to W23, and let admin take out single lectures, for example on holidays

3.5 WHEN a lecture of the preview already exists (2.5), THE system SHALL show it as "موجودة بالفعل" and not create it again

3.6 WHEN a value is missing or an end time is wrong, THE system SHALL reject the request as in 2.3 and 2.4; WHEN the last date is before the first date, it SHALL use the error message "تاريخ النهاية يجب أن يكون بعد تاريخ البداية"

3.7 WHEN no lecture is left to create, THE system SHALL save nothing and show "لا توجد محاضرات جديدة في هذه الفترة"

3.8 WHEN the action would create more than 200 lectures, THE system SHALL reject it with error message "الحد الأقصى 200 محاضرة في المرة الواحدة"

3.9 WHEN admin confirms, THE system SHALL create all lectures of the preview or none of them

3.10 THE system SHALL treat each created lecture as a single lecture, so that a change to one never changes the others

### Requirement 4: Changing, Cancelling and Restoring Lectures

**User Story:** As an admin, I need to correct the schedule at any time so that it matches what really happens, without losing attendance.

#### Acceptance Criteria

4.1 THE system SHALL allow admin to change the date and times of a lecture at any time, with the checks of 2.3 to 2.6

4.2 WHEN the lecture has recorded attendance, THE system SHALL show warning W25 and, after the confirmation, keep the attendance

4.3 WHEN a lecture with recorded attendance would get a start time that has not come yet, THE system SHALL reject the request with error message "سُجّل حضور هذه المحاضرة، فلا يمكن نقلها إلى موعد لم يبدأ بعد"

4.4 WHEN admin chooses "إلغاء المحاضرة" and confirms, THE system SHALL show the lecture to its teachers and students as "ملغاة"

4.5 WHEN admin chooses "أُضيفت بالخطأ" and confirms, THE system SHALL hide the lecture from teachers and students, including in API responses, and keep showing it to admin with this mark

4.6 WHEN a lecture of 4.4 or 4.5 has recorded attendance, THE system SHALL show warning W25

4.7 WHILE a lecture is cancelled or marked "أُضيفت بالخطأ", THE system SHALL keep its attendance, show it only to admin, leave it out of all totals, and refuse changes to the attendance, date and times

4.8 WHEN admin chooses "تراجع" on such a lecture and confirms, THE system SHALL restore the lecture with its attendance, after the check of 2.5 and the warnings W19 and W21 to W23

4.9 THE system SHALL let admin select several lectures, also of different offerings, and in one action give them new start and end times, cancel them, or mark them "أُضيفت بالخطأ"

4.10 WHEN one of the selected lectures is refused by 2.5, 4.3 or 4.7, THE system SHALL save nothing and show which lectures are the reason, so that admin can take them out

4.11 WHEN the dates of a semester or the academic year of an offering change, THE system SHALL NOT change any lecture, and SHALL show admin "خارج تواريخ الفصل" beside each lecture that is now outside the semester

4.12 THE system SHALL never delete a lecture or an attendance record, and SHALL refuse deletion in the database

### Requirement 5: Who Is on the Attendance List

**User Story:** As a teacher, I need the right students on the list of each lecture so that nobody is marked absent from a lecture that was not theirs.

#### Acceptance Criteria

5.1 THE system SHALL put a student on the attendance list of a lecture when the student has an enrollment in its offering that started on or before the lecture day and did not end early before the lecture day

5.2 WHEN an enrollment ended early by leaving, removal or removal of the subject, THE system SHALL count its end date as the last day on the list; WHEN it ended by a transfer, the transfer date SHALL belong only to the new class

5.3 WHEN an enrollment did not end early, THE system SHALL keep the student on the list of later lectures of the offering, also after the semester ended or a year result was recorded; WHEN the student later leaves the class, is removed from it or transferred, the day of 5.2 SHALL be the last day here too, because a student who left sees no later lectures (brief, "Student book access")

5.4 WHEN a student already has recorded attendance in a lecture, THE system SHALL keep the student on its list, also when the lecture, the enrollment or the account changes later, except in the case of 5.7

5.5 THE system SHALL show each student once on a list, with the class through which the student was enrolled on the lecture day

5.6 THE system SHALL include students who take only this subject with a class, and SHALL NOT tell the teacher that a student repeats the subject

5.7 WHILE a student's membership is marked "أُضيف بالخطأ", THE system SHALL show attendance recorded through it only to admin, and leave it out of all lists and totals, unless the student is on the list through another enrollment

5.8 WHILE a student's account is deactivated, THE system SHALL leave the student out of the lists of lectures after the day of the deactivation

5.9 WHEN an enrollment is opened again (AS 12.1, AS 12.2) or an account is reactivated, THE system SHALL put the student on the lists of the lectures in between, with the status لم يُسجَّل

5.10 THE system SHALL show admin, below the list, the other students who have or had an enrollment in the offering, under the title "طلاب لم يكونوا مسجلين في هذا التاريخ", without those of 5.7; WHEN admin records attendance for one of them, THE system SHALL show warning W26 and then add the student to the list

5.11 WHEN a student moves to another offering of the same subject (AS 13.4), THE system SHALL keep the earlier attendance with the lectures of the old class, show it there to the student and admin, let admin change it (6.7), and not show it to the new teacher

5.12 WHEN the list is empty, THE system SHALL show "لا يوجد طلاب في هذه المحاضرة"

### Requirement 6: Who Records Attendance and When

**User Story:** As a teacher, I need to record attendance on the day of the lecture and correct my own mistakes that day so that the record is right.

#### Acceptance Criteria

6.1 THE system SHALL give every student on a list the status لم يُسجَّل until a person records another one, and SHALL never set غائب by itself

6.2 WHILE the start time of a lecture has not come, THE system SHALL show the list without a way to record, with the text "يبدأ تسجيل الحضور عند بداية المحاضرة", and refuse a request to record from anyone with the same text

6.3 THE system SHALL allow every teacher with an open assignment to the offering to record and change attendance from the start time until the end of the lecture day, also when another teacher recorded it

6.4 WHEN the lecture day has ended, THE system SHALL show teachers the attendance without a way to record or change it, with the text "انتهى يوم المحاضرة. تسجيل الحضور وتعديله للإدارة فقط", also when nothing was recorded, and refuse a teacher's request with the same text

6.5 THE system SHALL decide 6.2 to 6.4 by the server time at which the request arrives, never by the clock of the device

6.6 WHEN a teacher opened the list before the end of the day and saves after it, THE system SHALL save nothing, show the text of 6.4 and keep the teacher's choices visible on the page

6.7 THE system SHALL allow admin to record and change attendance at any time after the start time, also for past semesters and offerings without a teacher

6.8 WHEN admin moves a lecture to another date, THE system SHALL apply 6.2 to 6.4 to the new date

6.9 THE system SHALL allow a status to be changed back to لم يُسجَّل under the same rules

6.10 THE system SHALL NOT use attendance in any grade, year result, class label or move to the next year

### Requirement 7: Recording Page

**User Story:** As a teacher, I need to mark a large class on my phone in a few taps so that it takes little time from the lecture.

#### Acceptance Criteria

7.1 THE page SHALL show all students of the list on one page without page numbers, sorted by name, each with full name, class and the buttons "حاضر", "متأخر" and "غائب". One student has one status only. Where the name and the three buttons do not fit side by side, the buttons are below the name

7.2 WHEN the user chooses "تحديد الباقين حاضرين", THE page SHALL choose حاضر for every shown student whose status is لم يُسجَّل, and leave the others as they are

7.3 WHEN a list has 40 students and 3 of them are absent, THE page SHALL need at most 5 taps, not counting scrolling, from the open list to the saved attendance

7.4 WHEN the user taps the chosen status of a student again, THE page SHALL return the student to لم يُسجَّل

7.5 THE page SHALL offer a search by name and a filter by class, and keep all choices while they are used

7.6 THE page SHALL always show the button "حفظ الحضور" and the totals "حاضر: [count]، متأخر: [count]، غائب: [count]، لم يُسجَّل: [count]" on the screen while the user scrolls

7.7 WHEN the user chooses "حفظ الحضور", THE system SHALL save all changed statuses together in one request and show "تم حفظ الحضور"

7.8 WHEN some students are still لم يُسجَّل, THE system SHALL save the others and add the text "بقي طلاب بلا تسجيل. عددهم: [count]"

7.9 WHILE saving, THE page SHALL show "جارٍ التنفيذ…" and not accept a second tap on the button

7.10 WHEN the connection is lost or no answer arrives within 20 seconds, THE page SHALL show "تعذّر الحفظ. تحقق من الاتصال وحاول مرة أخرى", keep all choices, and never show "تم حفظ الحضور"

7.11 WHEN the user saves again after 7.10 and the first request had been saved, THE system SHALL show "تم حفظ الحضور" and make no second change

7.12 WHEN the user leaves the page with unsaved choices, THE page SHALL ask for confirmation, where the browser allows it

7.13 WHEN two people save different students of one lecture at the same time, THE system SHALL keep the choices of both

7.14 WHEN another person changed the status of a student after the page was opened, and the user chose a different status for the same student, THE system SHALL save nothing, keep the user's choices, and show "غيّر شخص آخر حضور بعض الطلاب، ولم يُحفظ شيء. راجع حضورهم ثم احفظ مرة أخرى" with each of these students and the status now saved; WHEN the user saves again, THE system SHALL save the user's choices

7.15 WHEN a request contains a student who may not be recorded in this lecture, THE system SHALL save the others and show "لم يُحفظ حضور بعض الطلاب لأنهم ليسوا في القائمة. عددهم: [count]", without names

7.16 WHEN the lecture was moved or cancelled after the page was opened, THE system SHALL save nothing and show the message of AS 20.10; WHEN it was marked "أُضيفت بالخطأ", THE system SHALL do the same for admin and answer a teacher as in 11.5

7.17 THE system SHALL show every status as text, not only as a color, and tell screen readers the student's name with each button

### Requirement 8: Admin Pages

**User Story:** As an admin, I need to see all lectures and the missing attendance so that I can call a teacher or complete the record myself.

#### Acceptance Criteria

8.1 THE system SHALL provide an admin page "المحاضرات", linked from the admin dashboard, that shows the lectures of today by default, with filters by period, class, subject, teacher and state

8.2 THE page SHALL show for each lecture the subject, classes, teachers, weekday, date, times and one state:

| Situation | State |
|-----------|-------|
| Cancelled | ملغاة |
| Marked as a mistake | أُضيفت بالخطأ |
| The start time has not come | لم تبدأ |
| The attendance list is empty | لا يوجد طلاب |
| Nobody has recorded attendance | لم يُسجَّل الحضور |
| Some students have recorded attendance | الحضور ناقص |
| All students have recorded attendance | سُجّل الحضور |

8.3 THE system SHALL provide the list "محاضرات ينقصها الحضور" of all lectures that have ended with the state لم يُسجَّل الحضور or الحضور ناقص, newest first, and show their number on the admin dashboard

8.4 WHILE the lecture day has not ended, THE list of 8.3 SHALL show "يمكن للمعلم التسجيل حتى نهاية اليوم" beside the lecture

8.5 THE offering page (AS 18.4) SHALL show the lectures of the offering, and for each student the number of lectures with each status

8.6 THE lecture page SHALL show admin for each recorded status who saved it last and when, and all earlier values with who changed them and when

8.7 THE student's academic record (AS 18.5) SHALL show the attendance of every enrollment, including those that ended early or are marked "أُضيف بالخطأ"

8.8 THE system SHALL show lists of lectures in pages of 20, and "لا توجد محاضرات" when a list is empty

8.9 WHEN admin opens a lecture that does not exist, THE system SHALL show the message of AS 18.11

8.10 THE offering page SHALL link to the page "كشوف للطباعة", made to print on A4 without the header, the links and the buttons of the site. It SHALL show one sheet for each class of the offering, each on a new page of paper, with the names in Arabic order, a number before each name, and empty boxes:

| Sheet | Students | Boxes |
|-------|----------|-------|
| كشف الحضور | Those on the attendance lists (Requirement 5) of one month that admin chooses | One for each lecture of the month that is neither cancelled nor a mistake, and "–" where the student is not on the list |
| كشف التواقيع | Those who take the offering today and have an active account | One wide box for the signature |

The sheets SHALL hold names and class, and no other data of a student

### Requirement 9: Teacher Pages

**User Story:** As a teacher, I need today's lectures first so that I can start recording at once.

#### Acceptance Criteria

9.1 THE system SHALL provide a page "محاضراتي", linked from the teacher dashboard, with the lectures of all offerings where the teacher has an open assignment: "اليوم" first, then "القادمة" from the nearest, then "السابقة" from the newest

9.2 THE page SHALL show for each lecture the subject, classes, weekday, date, times and the state of 8.2

9.3 WHEN a lecture of today has started and is not cancelled, THE page SHALL show the button "تسجيل الحضور", and also "سجّل الحضور قبل نهاية اليوم" while a student is still لم يُسجَّل

9.4 WHEN a teacher opens an earlier lecture, THE system SHALL show its attendance list, including students who left the class later, without saying that they left

9.5 WHEN a teacher opens an assigned offering (AS 19.3), THE system SHALL show its lectures, and for each student shown there the number of lectures with each status and the student's status in each lecture of this offering

9.6 WHEN a teacher is assigned to an offering, THE system SHALL show the teacher also the lectures and attendance from before the assignment

9.7 THE system SHALL NOT show a teacher the data of AS 19.5, the attendance of a student in other offerings, or who changed a status

9.8 THE system SHALL show lists of lectures in pages of 20, "لا توجد محاضرات" when a list is empty, and the message of AS 19.2 when the teacher has no open assignment

9.9 THE page of an assigned offering SHALL link to the sheets of 8.10 for this offering, only for a teacher with an open assignment to it

### Requirement 10: Student Pages

**User Story:** As a student, I need to see my next lectures and the days I attended or missed so that I can plan my week and follow my attendance.

#### Acceptance Criteria

10.1 THE system SHALL provide a page "محاضراتي", linked from the student dashboard, with the lectures that have not ended and have the student on their attendance list, from the nearest, with subject, weekday, date and times, and the word "اليوم" on those of today

10.2 WHEN one of these lectures is cancelled, THE page SHALL still show it with the word "ملغاة", and on a lecture of today with both words

10.3 THE system SHALL provide a page "سجل الحضور" with the ended lectures that have the student on their list, grouped by class and subject with the newest academic year first, each with date, times and حاضر, متأخر, غائب, "لم يُسجَّل" or "ملغاة"

10.4 THE page SHALL show for each subject the totals "حاضر: [count]، متأخر: [count]، غائب: [count]". A late lecture is in its own number, not in حاضر

10.5 THE system SHALL link each subject on the student's class page (AS 19.7) to its attendance, for current and past classes with any label

10.6 WHEN an enrollment ended early, or the student left its class after the semester (5.3), THE system SHALL show the student only lectures up to the last day of 5.2 that were added to the site on or before that day, and every lecture in which the student has recorded attendance, except those hidden by 4.5 or 5.7

10.7 WHEN a student repeats a subject, THE system SHALL show the attendance of each time separately, with its class and academic year

10.8 WHEN a status is saved or corrected, THE system SHALL show the student the new status from the next request, without who recorded or changed it

10.9 THE system SHALL NOT show a student the attendance list, or the names, number or attendance of other students

10.10 THE system SHALL show both lists in pages of 20, "لا توجد محاضرات قادمة" when 10.1 finds nothing and "لا توجد محاضرات سابقة" when 10.3 finds nothing

### Requirement 11: Permissions

**User Story:** As the academy, we need every request checked on the server so that nobody sees or changes attendance without permission.

#### Acceptance Criteria

11.1 THE system SHALL allow only admin to add, change, cancel, restore or mark lectures, and to use the pages of Requirement 8

11.2 THE system SHALL allow only admin, and teachers under 6.3, to record or change attendance

11.3 WHEN a teacher or student calls an action that 11.1 or 11.2 does not allow, THE system SHALL change nothing and return the error message of AS 20.2; only a teacher with an open assignment to the offering SHALL get the texts of 6.2 and 6.4 instead

11.4 WHEN a teacher requests a lecture of an offering without an open assignment, or a student requests a lecture or attendance that Requirement 10 does not show, or either opens an admin page of this spec, THE system SHALL return no data and show the message of AS 20.4

11.5 WHEN a teacher or student requests a lecture ID that does not exist or is marked "أُضيفت بالخطأ", THE system SHALL answer exactly as in 11.3 for an action and 11.4 for a page

11.6 WHEN admin ends a teacher's assignment, THE system SHALL refuse that teacher's next request for the lectures and attendance of the offering, also on the lecture day and when the recording page is already open

11.7 WHILE a teacher's assignment to an offering of a past semester is open, THE system SHALL let the teacher view its lectures and attendance, and apply 6.4 to changes

11.8 WHEN a visitor without a valid session opens a page or calls an action of this spec, THE system SHALL apply AS 20.3

11.9 THE system SHALL take the identity of the user from the session (AS 20.8), and check the permission before the time rules of Requirement 6

11.10 THE system SHALL send to the browser only the data that the page of that role shows

### Requirement 12: Audit, Safe Changes and Later Specs

**User Story:** As an admin, I need a record of every change to lectures and attendance so that I can answer questions about them later.

#### Acceptance Criteria

12.1 WHEN a change of this spec is saved, THE system SHALL record an audit log entry in the same transaction (FA 14.16), with one of these actions:

| Change | Action |
|--------|--------|
| Lecture added, alone or with weekly lectures | `lecture_created` |
| Date or times changed | `lecture_updated` |
| Lecture cancelled | `lecture_cancelled` |
| Lecture marked "أُضيفت بالخطأ" | `lecture_added_by_mistake` |
| Lecture restored with "تراجع" | `lecture_restored` |
| Status changed from لم يُسجَّل to حاضر, متأخر or غائب | `attendance_recorded` |
| Status changed between حاضر, متأخر and غائب | `attendance_changed` |
| Status changed back to لم يُسجَّل | `attendance_cleared` |

12.2 THE system SHALL record a separate entry for each lecture, and for attendance for each student

12.3 THE system SHALL include in each entry the offering, the lecture, the old and new values and the confirmed warnings (AS 1.9), and for attendance also the student and the class

12.4 WHEN a saved status is the same as before, THE system SHALL record no entry for it

12.5 WHEN the audit entry cannot be saved, THE system SHALL save no part of the change

12.6 THE system SHALL NOT write phone numbers or any part of ID numbers in these entries

12.7 THE system SHALL change lectures and attendance only through a submitted request; opening a page SHALL never change data

12.8 WHEN the same request is submitted twice, or the lecture changed after admin opened the page, THE system SHALL apply AS 20.9 and AS 20.10

12.9 THE system SHALL keep at most one status for each student in each lecture, also when two requests arrive at the same time, and connect it to the student's enrollment (AS 21.9)

12.10 THE system SHALL report recorded attendance to the check of AS 21.12, also from a cancelled lecture, so that warning W16 appears

12.11 THE development seed SHALL add past, current and upcoming lectures with all three statuses

## Decisions

| # | Point | Decision |
|---|-------|----------|
| 1 | Room, title or online link | Not in version 1. A lecture has only a date and times |
| 2 | Attendance after a change of class in the middle of a semester | It stays with the lectures of the old class. The student and admin see it, and admin can change it |
