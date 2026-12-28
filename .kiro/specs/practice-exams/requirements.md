# Requirements Document

**Status:** approved, 2026-12-27. The former open points are decided, see "Decisions" at the end.

## Introduction

This specification covers the practice exams that students create for themselves from the question bank, and the reports of wrong questions, from practice exams and from the results of real exams, that admin reviews.

It builds on `foundation-auth`, `academic-structure` (enrollments), `question-bank-exams` (bank, exams, release) and `exam-taking` (open exams, question display).

**References:** "FA", "AS", "QE", "ET" and "GR" are `foundation-auth`, `academic-structure`, `question-bank-exams`, `exam-taking` and `grades`, each with the criterion number. A number without letters is in this document.

**Not in this spec**

- Creating questions with AI, answer explanations, a timer, and a choice of difficulty or chapter.
- Demo exams (امتحان تجريبي). Teachers create them, and they belong to specs 6 and 7.
- Statistics, rankings, and a page with the practice results of students for teachers or admin.
- New warnings. No admin action of this spec breaks an academic rule.

**What the system cannot prevent:** students can photograph the questions, and with 50 practice exams of 30 questions a day a student can see most of a bank of some hundred questions. The limits only stop automatic mass requests. Practice exams may contain questions of a coming official exam, with their answers after the submission. The project owner decided this on 2026-12-27. Only the closing during an open exam (Requirement 2) separates practice from the exam.

## Glossary

| Term | Arabic in the UI | Definition |
|------|------------------|------------|
| Practice exam | اختبار تدريبي | Questions of one subject, picked at random for one student. Never a grade |
| Allowed question | - | A question of the subject that is not hidden (QE 12.6). It may also be in an official or demo exam |
| Unfinished | لم يكتمل | Created, not submitted and not ended |
| Ended without result | - | A practice exam that can no longer be submitted (1.11, 3.6) |
| Details | - | The questions, options, own answers and correct answers of a submitted practice exam |
| Open exam | امتحان مفتوح | An official exam that closes practice in its subject for this student (Requirement 2) |
| Report | إبلاغ | A student's message that a question is wrong |
| Offering, enrollment, ended early | see `academic-structure` | Same meaning as in that spec |

## Requirements

### Requirement 1: Creating a Practice Exam

**User Story:** As a student, I need to create a practice exam from any subject I study or studied so that I can test myself at any time.

#### Acceptance Criteria

1.1 THE system SHALL provide a page "الاختبارات التدريبية", linked from the student dashboard, with every subject in which the student has or ever had an enrollment, each once: first those with an active enrollment, then the others, closed under "مواد سابقة" (open when no subject is active), because after some years they are many and would push the list of the practice exams out of sight

1.2 THE system SHALL include subjects of enrollments that ended early or are completed, subjects that were removed from the class, and stopped subjects; it SHALL NOT include a subject that the student has only through a membership marked "أُضيف بالخطأ", or in which the student never had an enrollment

1.3 WHEN the student has no such subject, THE page SHALL show "لا توجد مواد متاحة للتدريب"

1.4 WHEN the student chooses "اختبار جديد" for a subject, THE system SHALL ask only for the number of questions, with 10 filled in; WHEN it is not a whole number from 5 to 30, in digits 0123 or ٠١٢٣, THE system SHALL create nothing and show "أدخل رقمًا بين 5 و30"

1.5 THE system SHALL pick the questions on the server at random from all allowed questions of the subject, each with the same chance, whatever the difficulty and whether the student saw them before, and no question twice in one practice exam

1.6 WHEN at least 5 but fewer questions than wanted are allowed, THE system SHALL create nothing yet and ask "المتاح الآن [count:question] فقط. هل تريد إنشاء اختبار بهذا العدد؟" (the number together with the right form of its noun, also in 1.10) with the buttons "إنشاء الاختبار" and "رجوع"

1.7 WHEN fewer than 5 questions are allowed, also in an empty bank, THE system SHALL create nothing and show "لا توجد أسئلة كافية في هذه المادة الآن"

1.8 THE system SHALL let a student create at most 50 practice exams on one day, over all subjects, as a setting of the server; the day SHALL be the calendar day in Asia/Hebron by the time of the server

1.9 THE system SHALL count every created practice exam, also an unfinished one, and not a refused request; requests at the same time SHALL never pass the limit

1.10 WHEN the limit is reached, THE system SHALL refuse with "وصلت إلى الحد اليومي: [count:practiceExam]. يمكنك إنشاء اختبار جديد غدًا"; unfinished practice exams SHALL stay usable

1.11 THE system SHALL keep at most one unfinished practice exam for each student and subject, also when two requests arrive at the same time; WHEN the student creates a new one, THE system SHALL first ask "لديك اختبار لم يكتمل في هذه المادة. سينتهي بلا نتيجة إذا أنشأت اختبارًا جديدًا." and, after the confirmation, end the old one without result for good; one that has already ended by 3.6 SHALL need no question

1.12 WHEN a bank has 5,000 questions, THE system SHALL create a practice exam within 2 seconds, measured on the server

### Requirement 2: Closed During an Open Exam

**User Story:** As the academy, we need practice in a subject to stop while the student has an exam in it so that practice does not help during the exam.

#### Acceptance Criteria

2.1 THE system SHALL use the one check of ET 10.8 for "this student has an open exam in this subject", by the time of the server, and count only a midterm, final or additional exam, not a demo exam

2.2 WHEN the student has a makeup exam that was not withdrawn, THE start and end of the latest one SHALL count in place of those of the exam (own period of `exam-taking`), also when the enrollment ended early

2.3 THE exam SHALL also be open WHILE the student has a running attempt in it, for example when admin gave a makeup exam for a later day during the attempt (ET 9.2); it SHALL NOT be open for a student without a makeup exam after its release, also when admin set a later end (QE 12.3). A cancelled exam SHALL be open only WHILE the student has a running attempt in it, until its deadline: admin can restore the exam, and the student would continue with what practice had shown

2.4 THE exam SHALL be open whether or not the student has started or already submitted it; it SHALL NOT be open before its start, between its end and the release of the results, or because of an undecided makeup request

2.5 WHILE an exam is open for the student, THE system SHALL refuse in its subject, in every offering and class, to create, open, answer and submit practice exams and to show details, and show "لديك امتحان مفتوح في هذه المادة: [exam]. يعود التدريب بتاريخ [date] في [time]" with the latest end. For a cancelled exam the text is the same: the student has started it and knows it

2.6 THE system SHALL keep the other subjects of the student, and the same subject for other students, available

2.7 WHEN an exam opens while a practice exam of the subject is unfinished, THE system SHALL keep the answers saved so far and let the student continue after the exam closed, if the time of 3.6 is not over

2.8 WHEN an exam is published, moved, cancelled or returned to a draft, or a makeup exam is given, changed or withdrawn, THE system SHALL apply 2.1 to 2.5 from the next request

### Requirement 3: Answering and Submitting

**User Story:** As a student, I need to answer without time pressure and continue later so that I can practice in short breaks.

#### Acceptance Criteria

3.1 THE system SHALL show the questions as in ET 4.1, 4.2, 4.4, 4.5 and 4.8, in the order of the random selection and with the options in the order of the bank, without points, a time or shuffled options

3.2 THE system SHALL save each chosen answer at once, with the states "جارٍ الحفظ…" and "تم الحفظ" of ET 5.3, and show the saved answers when the student continues, also on another device

3.3 WHEN an answer cannot be saved because of the connection, THE page SHALL keep it, show "تعذّر الحفظ. تحقق من الاتصال وحاول مرة أخرى", and send it again with the next answer, after a few seconds, or with the submission

3.4 WHEN the student chooses "إرسال الإجابات", THE system SHALL ask for confirmation with the dialog of ET 7.1 and 7.2, and count questions without an answer as wrong

3.5 WHEN a practice exam is submitted twice or from two devices, THE system SHALL keep the first submission and show its result; an answer that arrives after it SHALL change nothing and get the message of AS 20.10

3.6 WHEN 24 hours have passed since the creation without a submission, THE system SHALL end the practice exam without result and answer a later request for it with "انتهى هذا الاختبار. أنشئ اختبارًا جديدًا"

3.7 WHEN a question is hidden after the creation, THE practice exam SHALL keep it, with its answer and score; hiding SHALL only keep it out of new practice exams

3.8 WHEN a question is edited in the bank after the creation, THE practice exam SHALL keep the version from its creation for the text, the options and the score

3.9 THE system SHALL show the list with unfinished practice exams first, each with subject, number of questions, answered questions and the button "متابعة الاختبار"

### Requirement 4: Result and Earlier Practice Exams

**User Story:** As a student, I need my score and the correct answers after submitting so that I learn from my mistakes.

#### Acceptance Criteria

4.1 WHEN a practice exam is submitted, THE system SHALL show at once "نتيجتك: [correct] من [total]", with one point for each question, and for each question the text, all options, "إجابتك" and "الإجابة الصحيحة" beside the options they belong to, and "إجابة صحيحة", "إجابة خاطئة" or "بلا إجابة", as text and not only as a color

4.2 WHEN a question was edited after the creation, THE details SHALL show beside it "عُدّل هذا السؤال بعد إنشاء الاختبار، وقد تكون إجابته هنا غير دقيقة"

4.3 THE system SHALL show the student the details for 24 hours after the submission, and afterwards only the subject, date, number of questions and score

4.4 WHEN a question was hidden after the creation, THE details SHALL still show it, without saying that it is hidden

4.5 WHEN the details are closed by 4.3, THE system SHALL show "لم تعد أسئلة هذا الاختبار متاحة" and keep the score

4.6 WHEN a submission arrives while an exam is open (2.5), THE system SHALL save nothing and show no score or answer, only the text of 2.5

4.7 THE page SHALL list the submitted practice exams of all subjects of 1.1, newest first, in pages of 20, without an end of time, and "لا توجد اختبارات تدريبية بعد" when there are none; practice exams that ended without result SHALL NOT appear

4.8 THE system SHALL NOT use practice exams in any grade, average, year result or attendance, in the list of GR 7.5, or in the check of AS 21.12

4.9 THE system SHALL show the practice exams, answers and scores of a student only to that student, not to other students, teachers or admin

### Requirement 5: Reporting a Wrong Question

**User Story:** As a student, I need to report a question that looks wrong so that admin can correct it for everyone.

#### Acceptance Criteria

5.1 THE details SHALL show for each question the button "الإبلاغ عن خطأ", which asks "ما الخطأ في السؤال؟" with a text of up to 500 characters

5.2 WHEN the text is empty, THE system SHALL save nothing and show "اكتب الخطأ الذي وجدته"; WHEN it is too long, it SHALL show "النص أطول من الحد المسموح"

5.3 WHEN the report is saved, THE system SHALL show "تم إرسال الإبلاغ. شكرًا لك" and from then on "أبلغت عن هذا السؤال" in place of the button

5.4 THE system SHALL accept one report for each student, version of a question and place, also when two requests arrive at the same time, and answer another one with "أبلغت عن هذا السؤال من قبل"; all practice exams together are one place, and each exam is a place of its own; THE system SHALL NOT show or answer in one place that the question was reported in another one, because this would tell the student that the question is also there

5.5 THE system SHALL accept a report only while the details are available to this student (4.3, 2.5), and otherwise refuse with the text shown for the details

5.6 THE system SHALL accept at most 20 reports for each student and day (1.8), and refuse more with "وصلت إلى الحد اليومي للإبلاغات. حاول غدًا"

5.7 THE system SHALL NOT change the question or its use in practice because of a report, and SHALL NOT tell the student what admin decided, or whether others reported the question

5.8 WHILE the page of an exam shows this student the result with the correct answers (ET 11.1 to 11.6), and the student has an attempt in this exam, THE page SHALL show for each question the same button, with 5.2 to 5.4, 5.6 and 5.7 (both kinds count together); before the release, during an own makeup exam, without an own attempt, and for an exam that is not an own exam, a question that is not in this exam, or an ID that does not exist, THE system SHALL save nothing and answer the same way in all cases, with AS 20.2; the report SHALL change no points and no grade

### Requirement 6: Reviewing Reports

**User Story:** As an admin, I need the reported questions in one list so that I can correct the bank quickly.

#### Acceptance Criteria

6.1 THE system SHALL provide an admin page "الإبلاغات عن الأسئلة", linked from the admin dashboard with the number of questions that have open reports, with one entry for each of these questions, the one with the oldest open report first, in pages of 20

6.2 THE entry SHALL show the subject, the question as it is now in the bank with its options and correct answer, "مخفي" if it is hidden, the number of open reports, and for each report the text, the student's name and the date

6.3 WHEN the question was edited after a report, THE entry SHALL show beside this report "عُدّل السؤال بعد هذا الإبلاغ" and the reported version; for a report from an exam (6.9) the text SHALL be "يختلف السؤال في هذا الامتحان عن نسخته الحالية في البنك", because an exam can keep another version from the start

6.4 THE entry SHALL offer "تعديل السؤال" (QE 4.1 to 4.4), "إخفاء السؤال" (QE 4.5) and "تمت المراجعة"; after an edit, QE 4.4 SHALL show the exams that still contain the old version

6.5 WHEN admin chooses "تمت المراجعة" and confirms, THE system SHALL close the reports that admin saw, and keep a report that arrived later open; editing or hiding a question SHALL close no report by itself

6.6 THE page SHALL offer filters by subject and by "مفتوحة" and "تمت مراجعتها", and let admin open closed reports again with "تراجع"; closed reports SHALL show who closed them and when

6.7 WHEN a list is empty, THE page SHALL show "لا توجد إبلاغات"

6.8 THE system SHALL never delete a report, and SHALL show the text of a report as plain text and only to admin

6.9 WHEN a report came from the result of an exam (5.8), THE entry SHALL say so beside the report, with a link to the page of this exam; for a report from a practice exam it SHALL NOT say from which one (4.9)

### Requirement 7: Permissions and Secrecy

**User Story:** As the academy, we need the server to protect answers and personal practice so that practice never helps during an official exam.

#### Acceptance Criteria

7.1 THE system SHALL allow only students to create, answer and submit practice exams and to send reports, each only for the own account, and only admin to see and close reports

7.2 WHEN a user calls an action that 7.1 does not allow, THE system SHALL change nothing and return the error message of AS 20.2; WHEN a user opens a page that 7.1 does not allow, THE system SHALL show the message of AS 20.4

7.3 WHEN a student requests a practice exam of another student, a subject that 1.2 does not allow, or an ID that does not exist, THE system SHALL return no data and answer the same way in all three cases, with AS 20.2 for an action and AS 20.4 for a page

7.4 WHEN a visitor without a valid session opens a page or calls an action of this spec, THE system SHALL apply AS 20.3

7.5 UNTIL the practice exam is submitted, THE system SHALL send the student for each question only the text, the options and the own answer, and SHALL NOT send, in any page, response, error or address, the correct answer, whether an answer is right, the difficulty, or the ID of the question in the bank; ET 13.3 SHALL apply to saving

7.6 THE system SHALL never send a student the difficulty, who wrote a question, whether it is hidden, or that it is or was in an exam

7.7 THE system SHALL check 1.2 and 2.5 on the server for every request that creates, opens, answers or submits a practice exam or shows details

7.8 WHEN an exam opens at the same moment as a practice exam is created, answered or submitted, THE time of the server when it saves SHALL decide: from the start of the exam nothing is saved and no question, answer or score is shown

7.9 THE system SHALL take the identity of the student from the session (AS 20.8), and apply QE 12.7 to logs, also for texts of reports, and QE 12.8 after logout

7.10 THE system SHALL apply AS 18.9 to all pages of this spec, and ET 15.2 and 15.3 to answering and results

### Requirement 8: Audit and Safe Changes

**User Story:** As an admin, I need a record of how reports were handled so that I can answer questions about them later.

#### Acceptance Criteria

8.1 WHEN one of these changes is saved, THE system SHALL record an audit log entry in the same transaction (FA 14.16), and save no part of the change when the entry cannot be saved:

| Change | Action |
|--------|--------|
| Report sent by a student | `question_reported` |
| Reports of a question closed (one entry) | `question_reports_closed` |
| Reports of a question opened again (one entry) | `question_reports_reopened` |

8.2 THE system SHALL include in each entry the IDs of the subject, the question and the reports, for a report from an exam also the ID of the exam, and SHALL NOT include the text of the report or the question

8.3 THE system SHALL record no audit entry for creating, answering or submitting a practice exam; its own data keeps the times

8.4 THE system SHALL change data only through a submitted request; opening a page SHALL never change data, so 2.5, 3.6 and 4.3 SHALL be decided from the saved data at each request; it SHALL apply AS 20.9 to a request that is sent twice

8.5 THE development seed SHALL add a submitted and an unfinished practice exam, an open and a closed report, and a subject that is closed by an open exam

## Decisions

The project owner answered or accepted these on 2026-12-27.

| # | Question | Decision |
|---|----------|--------------------|
| 1 | A teacher's demo exam (0%) can stay open for weeks. Does it also stop practice exams in its subject while it is open? | No. Only the midterm, the final and other exams with a percentage stop practice |
| 2 | How long can a student open the questions and answers of an old practice exam again? | 24 hours. After that only the score stays |
| 3 | Are questions of official exams left out of practice? | No. "The practice exams can have exams questions"; when the real exam starts, practice in its subject is closed until the exam ends. This changed 3.7, 4.4 to 4.6, 7.7 and 7.8 |
