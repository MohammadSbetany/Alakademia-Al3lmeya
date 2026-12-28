# الأكاديمية العلمية للعلوم الشرعية

## Overview

A responsive web app for an Islamic studies academy. The entire UI is in Arabic, RTL, and mobile-first. Roles: admin, teacher, student.

## Admin freedom

Academic rules never block admin. When an action breaks a rule, e.g. a fourth subject in a semester or year 3 without the recitation, the site shows a warning, admin can confirm and continue, and the change is audited. Admin can also change any result.

This does not remove the protection of the data itself: the audit log and history cannot be deleted, exact duplicates and impossible dates are refused, admin cannot deactivate their own account or the last admin, and an admin account is created only by another admin, after a warning, or with the server command (owner, 2026-12-28).

## Accounts

No public sign-up. Registration happens offline; an admin creates every account.

Login uses only the phone number + ID number, for every role. There is no password and no activation code: when both numbers belong to an active account, the user enters immediately, also the first time. Admins have no extra step. (Decided by the owner on 2026-12-27; it replaces the older rule with passwords.)

ID numbers are unique per person; phone numbers may be shared.

Rate-limit and lock repeated failed logins: 5 failures for a phone + ID combination within 15 minutes locks that combination for 15 minutes; 20 failures for any phone number locks that phone; 20 failures for any ID number locks that ID number; 200 failures from an IP locks that IP (many students can share one). All use the same error message to prevent account enumeration.

ID numbers are stored as HMAC-SHA256 for lookup and uniqueness, plus the last 4 digits separately for display. ID numbers are masked in the UI and never logged. When admin changes a user's phone number or ID number, that user is logged out everywhere.

Removing a person deactivates them; academic history is never deleted.

## Academic structure

The program is 4 study years. Each year has 2 semesters with 3 subjects each.

Admin sets the academic year start and end dates. Default is September 1 to June 30 (Asia/Hebron timezone).

A new first-year intake opens every academic year.

A class belongs to one academic year and one study year. There can be several per study year, e.g. men, women morning, women evening. Admin creates any number, including mid-year for special situations.

Each subject has a book. When creating a class, admin picks its subjects from the subject list.

A "subject offering" is a subject taught in a specific semester by assigned teacher(s). One offering can serve students from several classes. Multiple teachers assigned to one offering all have equal access to grade entry, attendance, and exam creation.

Students belong to a class and are enrolled per subject offering. A student may repeat a whole year, or repeat failed subjects. A student normally takes a maximum of 3 subjects in a semester, repeated subjects included, because there are only 3 time slots. Admin gets a warning above 3 and can continue. When a student repeats a subject, admin chooses which of the new semester's subjects the student keeps. A subject left out is taken later, and its study year stays unfinished until then.

Moving to the next year: a student with no failed subject moves automatically (to year 3 only with the 2 juz' recitation, see "Grades"). Admin sets a "next class" for each class; without it, the student waits on a list until admin chooses. For a student with failed subjects, admin chooses to move them or keep them in the same year. Admin can give any student any subject, e.g. a first-year subject to a fourth-year student. The label of the old class follows admin's choice: moved up is "ناجح", kept is "لم ينجح".

Students who are already in years 2 to 4 when the site starts are added directly to their class. Their old grades are not entered, so the overall grade counts only years studied in the site.

When a student changes class in the middle of a semester, the grades of the same subject move with them, and admin can correct them.

Teachers see only the name and class of their students, not the phone number.

Repeated subjects count toward their original study year only and do not affect current year grades.

Admin adds/removes students in classes and offerings, and adds/removes teachers. Admin can create classes any time.

**Class enrollment history:**

A student permanently keeps every class they were ever enrolled in. Leaving, being removed, passing or failing never hides the class or its books.

Each class on the student's page shows a status label: "حالي" (current), "ناجح" (passed), "غادر الصف" (left, or removed by admin), "لم ينجح" (failed).

"غادر الصف" is used for both leaving and removal, so students see a neutral word. Admin sees the exact reason and date.

A student repeating a year or subject sees both the old and the new class, each with its own label.

Removing a student from a class only ends the enrollment. Never delete the record.

Exception: when admin added a student to a class by mistake, admin can mark it "أُضيف بالخطأ". The student then does not see that class, and admin still sees the record. This is meant for a student with no attendance, exam or grade there.

## Books

Students and teachers can read a subject's book online or download it.

Admin uploads the PDFs, up to 500 MB each. When a subject gets a new book, admin chooses the academic year it starts from, and classes of earlier years keep the book they studied. A better scan of the same book replaces the file for everyone.

**Teacher book access:** a teacher can always read and download the books of every subject they teach or ever taught, also after admin removed them from it.

**Student book access:**

For any past class (regardless of status: passed, failed, or left), the student can read and download its books, and see their own attendance and grades from that time.

If the student left or was removed, they cannot see lectures or official exams added after that date, and cannot take that class's official exams [DEFAULT].

Students can use the practice exams for subjects of past classes too.

A deactivated account cannot log in, so it has no access at all.

## Book text extraction

Removed from version 1. The questions are prepared outside the app and imported, so nothing needs the text of the books. All books are scanned PDFs, and students and teachers read and download the scan.

## Lectures and attendance

Admin schedules lecture dates and times per offering.

The teacher records present, late or absent (حاضر، متأخر، غائب) for each lecture.

Students see upcoming lectures and the days they attended, came late or missed.

The teacher can change attendance until the end of the same day. After that, only admin can correct it. All changes are audited.

When a student changes class in the middle of a semester, the attendance stays with the lectures of the old class. The student and admin still see it, and admin can change it.

Attendance is informational only and tracked for academic records. It does not affect grades or passing status.

## Question bank and official exams

Every offering starts with two official exams: midterm and final. Only admin can add more exams with a percentage. Admin and teachers can create demo exams (0%).

All questions are multiple choice with exactly one correct answer.

Each subject has one question bank, which stays the same when the subject gets a new book. It contains hundreds of questions covering all material at easy, hard, and medium difficulty levels. The questions are prepared outside the app. Admin imports them from Word files containing the question text and multiple-choice options (one correct, rest false).

**Question file format:** a Word file (.docx) in the Aiken format in Arabic, with an extra line for difficulty. Always 4 options and one correct answer, and an empty line between questions:

```text
ما حكم النية في الوضوء عند جمهور الفقهاء؟
أ) سنة
ب) فرض
ج) مكروهة
د) مباحة
الإجابة: ب
الصعوبة: سهل
```

Verses and hadiths in questions are written with tashkeel. They are never used for fill-in questions, because this misrepresents them.

The difficulty is سهل, متوسط or صعب. Without this line, it is متوسط. Before saving, the site shows admin all questions and marks those with mistakes, e.g. a missing answer.

Teachers create official exams by viewing the whole bank and selecting questions from it, or by writing their own. Teachers set points per question (default 1).

Students' practice exams use the same bank. The bank has all questions, and a practice exam may also contain questions of official exams (owner, 2026-12-27). Practice is closed in a subject while the student has an open exam in it.

An exam has a start and end date.

It also has a duration in minutes, one attempt, autosave, auto-submit when time ends, and optional shuffling of questions and answers.

While an exam is open, admin and the offering's teachers can share its link. A student who opens it logs in and then reaches the exam. One exam can be for several classes at the same time, with one link: the site knows the class of each student.

Before an exam, admin can ask questions that are not part of it: open questions and checkboxes, for example to accept the terms. Admin chooses which of them a student must answer to continue. They have no points, and the exam time starts after them.

After the first student starts, exam content is locked. Editing a bank question never changes past exams.

After submitting, a student sees only a confirmation. Students cannot see grades or correct answers, including in API responses, until the results are released: after the exam end date and after the last makeup exam ends, at the same time for everyone. Admin and the offering's teachers can see the correct answers earlier, because they write the exam.

No submission means zero. Admin can grant individual makeup exams. Students request makeup exams with a reason; admin approves or rejects. A request is possible until 24 hours after the exam ends, and results wait for this time and for every undecided request. For a demo exam, a request is possible until it ends. Makeup exams must end before the next semester starts. Results are published only after all makeup exams end. When admin gives a makeup exam after the results are already visible, admin gets a warning, and the results stay visible to the other students.

## Exams and percentages

Every offering starts with a midterm (40%), a final (40%) and activities (20%).

Admin can add more official exams to an offering, each with a name, dates and a percentage. Teachers add the questions, as for other exams.

Percentages apply to one subject in one semester. Admin can edit them, and they must total exactly 100%. Show the current total. While it is not 100%, admin can release the final subject grade only after a clear warning and a confirmation.

An exam can be 0%: a demo exam ("امتحان تجريبي"). Demo exams work like official exams and show results after the end date, but never affect grades. Label them clearly. Teachers can create demo exams for their offerings.

Demo exams set by teachers are different from practice exams that students generate themselves from the question bank.

After any grade is released, changing percentages needs confirmation, recalculates grades and is audited.

The full-marks message and answers PDF are prepared only for the midterm and final exams.

## Grades

Exam points are scaled to their configured percentage weight.

Exam grades are filled automatically when the results are released.

Until all parts exist, students see a partial grade clearly labelled as partial, e.g. "34 of 40 so far".

Teachers can enter/edit activities grades any time before the subject grade is released to students. After release, changes require admin confirmation and are audited.

Admin, or any teacher who teaches the student in that semester, can enter the recitation grade.

تسميع الحزب is pass/fail and separate from the 100 points. Admin chooses which hizb number(s) are required for each study year.

Recitation is recorded once at the end of each semester (2 per year). Each recording is for that semester's required hizb.

The pass mark is 60, configurable. Failing recitation is shown separately and does not fail a subject. Students still pass the semester and year, and a failed semester recitation does not stop them from moving up.

**Recitation for year 3:** to move from year 2 to year 3, a student must recite 2 juz' (40 Quran pages) in one session. The result is pass or fail. A student who passes can move up. A student who does not pass does not move up, even with passing academic grades. Admin and the student's teachers enter the result, and admin can change it or move the student anyway.

Teachers see only their own offerings. Admin sees everything. Every manual grade change is audited.

## Semester, year and overall grades

Subject grade = the weighted total of its exams and activities.

Semester grade = the average of the student's subjects in that semester, equally weighted.

Year grade = 50% semester 1 + 50% semester 2.

Overall grade = the average of the years the student has completed, whether 1, 2, 3 or 4.

Example: semesters 80 and 90 give a year grade of 85. Years of 85 and 75 give an overall grade of 80.

Students see their grades for each subject, semester and year, plus the overall grade. Admin sees them for every student.

Label unfinished semesters and years as partial, and do not count unfinished years in the overall grade.

If a student repeats a subject or a year, the latest result replaces the old one in the averages, if there is a subject that he did not redo in that year the grade will stay as it is. The old result stays in the history. A repeated subject counts toward its original study year.

Keep full precision in calculations and round only for display, to one decimal place.

Recitation (تسميع الحزب) stays pass/fail and is not part of any average.

## Publishing results

The site never sends messages itself. No WhatsApp API, no Telegram bot, no unofficial libraries, no third-party messaging services.

After the exam end date (and after any makeup exams end), the site automatically prepares:

(a) one Arabic message per class per exam: class name, subject, exam (midterm or final) and the names of that class's students who got full marks (100% before rounding)

(b) one Arabic answers PDF per exam, with every question and its correct answer. Classes that share the exam use the same PDF.

Admin has a "النتائج الجاهزة" page, designed for mobile first, filterable by class, subject and exam. The page shows nothing for an exam until its results are released. A makeup exam that admin gives later does not hide it again; the page then shows a note.

Each class message has a preview, a "مشاركة في واتساب" button and a "نسخ" button. The WhatsApp button opens https://wa.me/?text=... with the full message URL-encoded, so admin only chooses the group and presses send. If the text is too long for a reliable link, use the Web Share API or copy instead.

Each PDF has a preview, a "مشاركة في واتساب" button and a "تحميل" button. The share button uses the Web Share API with the PDF file. If the device does not support sharing files, download the PDF and show a short Arabic instruction to attach it in WhatsApp.

Give the PDF a clear Arabic file name: subject, exam, year.

If no student in a class got full marks, show "لا يوجد طلاب حصلوا على العلامة الكاملة" and hide that class's share button.

No sent status, no "mark as sent" button and no sending history.

If a grade or a correct answer is changed later, regenerate the message and the PDF automatically.

Only admin can access this page. Before the release time, the server must refuse access to the messages and PDFs.

Test on real Android and iPhone devices: Arabic text, line breaks, choosing a group, and sharing the PDF.

The full-marks messages and answers PDFs are prepared only for midterm and final exams, not for additional exams or demo exams.

## Practice exams

Available to students at any time.

The student picks a current or past subject and the number of questions, from 5 to 30. The system selects them randomly from that subject's question bank. The limit is 50 practice exams per student per day.

Questions are displayed with their multiple-choice options. After submission, students see their score and the correct answers. There are no answer explanations in the app.

While a student has an open exam, the student cannot create, open or continue practice exams in the subject of that exam until it closes. Other subjects stay available.

Practice results never affect grades.

Students can report incorrect questions. Admin reviews and corrects them in the question bank.

## Non-functional

Enforce permissions on the server for every request.

Store times in UTC, display in Asia/Hebron [DEFAULT].

Show digits as 0123. Users can type both 0123 and ٠١٢٣.

Automatic backups, and audit logs for grades, attendance and enrollment.

Automated tests for permissions, grade calculation and exam timing.

## Out of scope for version 1 [DEFAULT]

Payments, public registration, native mobile apps, live video, essay questions.
