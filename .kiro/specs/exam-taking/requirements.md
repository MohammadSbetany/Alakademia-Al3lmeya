# Requirements Document

**Status:** approved, 2026-12-27. The former open points are decided, see "Decisions" at the end.

## Introduction

This specification covers everything a student does with an official, additional, demo or makeup exam: the list of exams, starting, the exam screen, the timer, saving, submitting, the automatic end, the points, and the view of the results after the release. It also covers what admin and teachers see of these attempts.

It builds on `foundation-auth` (sessions, permission checks, audit log), `academic-structure` (offerings, enrollments), `lectures-attendance` (texts for a lost connection), `question-bank-exams` (exams, questions, makeup exams, release) and `grades`.

**References:** "FA" is `foundation-auth`, "AS" is `academic-structure`, "LA" is `lectures-attendance`, "QE" is `question-bank-exams` and "GR" is `grades`, each with the criterion number. A number without letters is in this document. This spec needs no new warnings.

**Not in this spec**

- Detection of cheating, and measures against copying, screenshots or changing to another app.
- Reopening an attempt, changing an answer for a student, or more time for one student. Admin gives a makeup exam (QE 11.2) or enters an admin grade (GR 3.5).
- Pausing an exam, going back into a submitted exam, and exams without a connection from start to end.

**What the site cannot prevent**

- A student can photograph questions, use a book or a second device, get help, or let another person log in with their phone number and ID number.
- When an exam is open for hours or days, students who finish early can tell others the questions. A short period between start and end, and shuffling, make this harder.
- An answer that never reached the site is lost when the device is lost, or when the time ends without a connection.

**Owned by other specs**

| Spec | Owns | Connection |
|------|------|------------|
| 6 `question-bank-exams` | Exams, questions, dates, lock, corrections, makeup exams and requests, the release check | It gets the data for "a student started this exam" (2.9). This spec uses its release check (QE 12.1, QE 12.3) |
| 8 `grades` | Grades, also 0 without a submission | It gets one result for each student and exam (10.5) |
| 9 `results-publishing` | Full-marks message and answers PDF | It uses the result of 10.5 |
| 10 `practice-exams` | Practice exams, also closing them while an exam is open | It gets the check of 10.8, and may use the question display of Requirement 4 |

## Glossary

| Term | Arabic in the UI | Definition |
|------|------------------|------------|
| Attempt | المحاولة | One student taking one exam or makeup exam once, from its start to its end |
| Own period | - | The start and end of the exam for one student: those of the student's latest makeup exam that was not withdrawn, or else those of the exam |
| Deadline | - | The moment when an attempt ends by itself (3.1) |
| Running, ended | جارٍ، انتهى | An attempt is running until it is submitted, its deadline comes, or 9.3 or 9.5 ends it |
| Saved answer | - | The option that the site has stored for a question of an attempt |
| Choice on the device | - | An option that the student chose and that the site has not confirmed as saved |
| Counting attempt | المحاولة المحتسبة | The one attempt of a student that gives the result of the exam (9.4) |
| Visible results | - | The exam is released (QE 12.1), and the student has no own makeup exam that has not ended (QE 12.3) |
| Offering, enrollment, assignment, ended early | see `academic-structure` | Same meaning as in that spec |
| Demo exam, makeup exam, released, content | see `question-bank-exams` | Same meaning as in that spec |

## Requirements

### Requirement 1: Exam List and Exam Page

**User Story:** As a student, I need to see my exams and their times so that I miss none of them.

#### Acceptance Criteria

1.1 THE system SHALL provide a page "امتحاناتي", linked from the student dashboard, with the own exams of the student in the groups "الآن", "القادمة" from the nearest, and "السابقة" from the newest, in pages of 20

1.2 THE system SHALL treat a published exam that is not cancelled as an own exam of a student in these cases only:

- the student has an enrollment in its offering that did not end early and started on or before the day the exam ends
- the student's enrollment ended early, on or after the day the exam ended, and started on or before that day
- the student has an attempt, or a makeup exam that was not withdrawn

An exam that ends at 00:00 ends on the day before (`academic-structure` 2.5): on the new day nobody could take it

1.3 WHILE the student's only enrollment in the offering is marked "أُضيف بالخطأ", THE system SHALL NOT treat its exams as own exams, also not with an attempt or a makeup exam

1.4 THE page SHALL show for each exam the name, type (QE 7.4), subject, start and end of the own period, duration and one state, the first one that applies:

| Situation | State |
|-----------|-------|
| The student has a running attempt | جارٍ |
| The own period has not started | لم يبدأ بعد |
| The student can start (2.1) | متاح الآن |
| The results are visible | ظهرت النتائج |
| The student submitted the counting attempt (9.4) | تم إرسال الإجابات |
| The counting attempt ended in another way | انتهى الوقت |
| None of the above | لم يُقدَّم الامتحان |

1.5 THE system SHALL show "امتحان تعويضي" beside an exam whose own period comes from a makeup exam, and "لا يُحتسب في العلامة" beside a demo exam

1.6 WHILE a student has a running attempt, THE dashboard and the page "امتحاناتي" SHALL show at the top "لديك امتحان جارٍ" with the exam, the remaining time and the button "متابعة الامتحان"

1.7 WHEN the student opens an own exam, THE exam page SHALL show the data of 1.4, the number of questions, the total points, and the button or state of the makeup request (QE 11.6, QE 11.8)

1.8 WHEN there is no exam to show, THE page SHALL show "لا توجد امتحانات"

### Requirement 2: Starting an Exam

**User Story:** As a student, I need to know the rules before the time starts so that I begin when I am ready.

#### Acceptance Criteria

2.1 THE system SHALL let a student start an exam only when all of these are true at the moment the request arrives at the server: the own period has started and not ended; the student has no attempt in this period; the student has an enrollment in the offering that did not end early, or a makeup exam; the exam is not yet released, or the student has a makeup exam

2.2 WHILE the student can start, THE exam page SHALL show the button "بدء الامتحان" and the text "لك محاولة واحدة. يستمر الوقت حتى لو أغلقت الصفحة أو انقطع الاتصال."

2.3 WHEN the time until the end of the own period is shorter than the duration, THE exam page SHALL also show "ينتهي الامتحان في [time]، والوقت المتاح لك [minutes:minute] فقط.", where [minutes:minute] is the number together with the right form of its noun (أقل من دقيقة, دقيقة واحدة, دقيقتان, 5 دقائق, 11 دقيقة)

2.4 WHEN the student chooses "بدء الامتحان", THE system SHALL ask "هل تريد بدء الامتحان الآن؟" with the buttons "بدء الامتحان" and "رجوع", and create the attempt only after the confirmation; opening, reloading or preloading a page SHALL never start an attempt

2.5 WHEN 2.1 refuses a start, THE system SHALL create no attempt and show the matching text:

| Situation | Text |
|-----------|------|
| The own period has not started | لم يبدأ الامتحان بعد. يبدأ بتاريخ [date] في [time] |
| The own period has ended, or the exam is released | انتهى هذا الامتحان |
| The student already has a running attempt | No text. The running attempt opens |
| The student already submitted the attempt | أرسلت إجابات هذا الامتحان من قبل |
| The attempt of the student already ended in another way | انتهت محاولتك في هذا الامتحان |

2.6 WHILE the exam page is open and the start comes, THE page SHALL show the button "بدء الامتحان" within 5 seconds without a reload

2.7 WHEN a start is sent twice, also from two devices at the same time, THE system SHALL create one attempt with one start time

2.8 WHEN the answer to a start is lost, THE system SHALL show the running attempt with its real remaining time when the student opens the exam again

2.9 THE system SHALL connect the attempt to the check of QE 10.12 in the same change that starts it, so that a start and a change of the content (QE 10.2), a return to a draft (QE 9.8), a new date, a cancelling or a withdrawal at the same moment are saved one after the other; the student SHALL get the content either completely from before the change or completely from after it

2.10 WHEN the student's session ends before the possible end of the attempt, THE exam page SHALL show before the start "ستنتهي جلستك قبل نهاية الامتحان. سجّل الخروج ثم ادخل من جديد قبل أن تبدأ."

2.11 WHEN 500 students start the same exam within one minute, THE system SHALL create an attempt for each of them and answer 95% of the requests within 3 seconds and all within 10 seconds, measured on the server

### Requirement 3: Time and End of an Attempt

**User Story:** As the academy, we need the server to measure the time so that every student gets exactly the same rules.

#### Acceptance Criteria

3.1 THE system SHALL set the deadline of an attempt to its start plus the duration of the exam, or to the end of the own period if this is earlier

3.2 THE system SHALL decide every time rule of this spec by the server time at which a request arrives, never by a time sent by the device; a request that arrives at or after the deadline SHALL be late

3.3 THE page SHALL show the remaining time from the server, stay within 2 seconds of it while it has a connection, and correct it when the page becomes visible again; a wrong or changed clock of the device SHALL NOT change it

3.4 WHILE the attempt is running, THE system SHALL let its time continue when the page is closed, the connection is lost, or the student is logged out or deactivated

3.5 WHEN the deadline comes, THE system SHALL treat the attempt as ended and submitted with its saved answers, from this moment, in every page and result, also when no browser is open and no background job has run

3.6 WHEN a save or submit request arrives late, THE system SHALL change no answer and return the state of 7.6

3.7 WHEN admin changes the duration or the end of the own period, THE system SHALL calculate the deadline of each running attempt again by 3.1; WHEN the new deadline has already passed, the attempt SHALL end at the moment of the change with all answers saved until then

3.8 THE system SHALL never open an ended attempt again, also not after a later end or a longer duration

### Requirement 4: Exam Screen

**User Story:** As a student, I need a calm screen that works on my phone so that I can think about the questions and not about the site.

#### Acceptance Criteria

4.1 WHEN an attempt starts or continues, THE system SHALL send all its questions in one answer, so that the student can read and answer all of them without a connection while the page stays open

4.2 THE page SHALL show one question at a time with "السؤال [number] من [count]", its points, its four options with the letters أ, ب, ج, د from top to bottom, and the buttons "السابق" and "التالي"

4.3 THE page SHALL always show the remaining time, the save state (5.3) and the button "إرسال الإجابات", also while the student scrolls, except when the window is too low for it (15.6)

4.4 WHEN the student chooses "كل الأسئلة", THE page SHALL show the numbers of all questions, each with "تمت الإجابة" or "بلا إجابة", and open the question the student chooses

4.5 THE page SHALL let the student choose exactly one option for a question and change it until the attempt ends

4.6 WHEN the shuffling of questions or options is on, THE system SHALL choose a random order for each attempt at its start, and keep it for this attempt on every device, after a reload and in the result view (11.2)

4.7 WHEN a shuffling setting changes after an attempt started, THE system SHALL keep the order of that attempt

4.8 THE page SHALL show the text and options as in QE 3.5 and QE 3.6, also without a connection

4.9 WHEN the student leaves the page while choices are only on the device, THE page SHALL ask for confirmation, where the browser allows it; leaving SHALL NOT submit the attempt

4.10 WHEN an exam of 50 questions starts on a connection of 1.6 Mbps, THE page SHALL show the first question within 5 seconds

### Requirement 5: Saving Answers

**User Story:** As a student, I need each answer saved at once so that I lose nothing when something goes wrong.

#### Acceptance Criteria

5.1 WHEN the student chooses an option, THE page SHALL send it to the server within 1 second, without a save button

5.2 WHEN an answer arrives before the deadline, THE system SHALL save it with the ID of the chosen option, never its letter or place, and with the server time

5.3 THE page SHALL show one save state: "جارٍ الحفظ…", "تم الحفظ" only after the server confirmed every choice, or the text of 6.1

5.4 WHEN the student changes an answer several times quickly, THE system SHALL keep the last choice, also when the requests arrive in another order

5.5 WHEN a saved choice is sent again, THE system SHALL confirm it and change nothing

5.6 WHEN a request contains a question that admin has just removed, THE system SHALL save the other answers and apply 8.3; WHEN it contains a question or option that does not belong to the attempt, THE system SHALL save nothing and return the error message of AS 20.2

5.7 WHEN 500 attempts are running and each saves an answer every 10 seconds, THE system SHALL save all of them and answer 95% within 1 second, measured on the server

5.8 THE system SHALL limit exam requests for each student, not for each IP address, because many students can share one; above 120 requests in a minute it SHALL answer with the text of FA 11.11, and the page SHALL keep the choices and send them later

### Requirement 6: Lost Connection, New Device and Several Pages

**User Story:** As a student with a weak connection, I need to continue where I stopped so that a problem with my phone does not cost me the exam.

#### Acceptance Criteria

6.1 WHEN a choice is not confirmed within 10 seconds or the connection is lost, THE page SHALL show "انقطع الاتصال. إجاباتك على هذا الجهاز، وستُحفظ في الموقع عند عودته. عددها: [count]", or "انقطع الاتصال. كل إجاباتك محفوظة في الموقع، ويمكنك المتابعة." when there is no such choice, and let the student continue

6.2 THE page SHALL try again at least every 10 seconds and when the connection returns, and send all choices on the device together

6.3 THE page SHALL keep these choices on the device so that they are still there after a reload, a closed browser, an empty battery or a new login, where the browser allows it

6.4 THE page SHALL keep on the device only the IDs of the attempt, questions and chosen options and what is needed for their order, never a text of a question or option; it SHALL send them only for the same attempt, and delete them when they are saved or the attempt has ended

6.5 WHEN the student opens a running attempt again, on the same or another device, THE system SHALL show the saved answers, the same order, the first question without an answer and the real remaining time, and send the choices of 6.3

6.6 WHEN the site saved an answer to the same question from another page after the choice on the device was made or last checked, THE system SHALL keep the saved answer and show it to the student

6.7 WHILE a running attempt is open in several pages, THE system SHALL accept answers and a submission only from the page that was opened last; every other page SHALL show "فُتح الامتحان في صفحة أخرى" with the button "المتابعة هنا", which makes it the page that is used and shows the saved answers

6.8 WHEN the session ends during an attempt, also because of a login on another device (FA 12.5), THE page SHALL, as an exception to the redirect of FA 12.2, accept no more choices, keep those on the device, and show the text of FA 12.2 with the button "تسجيل الدخول"; it SHALL NOT leave the page by itself

6.9 WHEN the student logs in again before the deadline, THE dashboard SHALL offer to continue (1.6)

6.10 WHEN the page cannot store choices on the device, THE exam SHALL work with the choices kept in the open page

### Requirement 7: Submitting

**User Story:** As a student, I need to submit once and be sure that it worked so that I can close the page without worry.

#### Acceptance Criteria

7.1 WHEN the student chooses "إرسال الإجابات", THE page SHALL ask "هل تريد إرسال الإجابات؟ لن تستطيع تغييرها بعد الإرسال." with the buttons "إرسال الإجابات" and "رجوع"

7.2 WHEN questions have no answer, THE dialog SHALL also show "أسئلة بلا إجابة. عددها: [count]" with a link to the first of them, and still allow the submission, also without any answer

7.3 WHEN the student confirms before the deadline, THE system SHALL save the choices on the device and end the attempt in one change, and then show "تم إرسال الإجابات" with the time of the submission and the text of 7.9

7.4 WHEN the submission gets no answer within 20 seconds, THE page SHALL show "تعذّر الإرسال. تحقق من الاتصال وحاول مرة أخرى", keep the exam open and the time running, and never show "تم إرسال الإجابات"

7.5 WHEN a submission is sent twice, THE system SHALL keep the first one and show the same confirmation; a save request that arrives after the submission SHALL change nothing

7.6 WHEN the remaining time reaches 0, THE page SHALL accept no more choices, send the choices on the device at once, and show "انتهى وقت الامتحان. تُحتسب الإجابات التي حُفظت في الموقع قبل نهايته.", and the text of 7.9 when the server has confirmed the end

7.7 WHEN choices on the device did not arrive before the deadline, THE page SHALL add to 7.6 "إجابات لم تصل قبل نهاية الوقت ولن تُحتسب. عددها: [count]" when it knows this, also when the student opens the exam later on this device

7.8 AFTER an attempt has ended and UNTIL the results are visible, THE system SHALL show the student only the exam page with 7.3 or 7.6, and no question, chosen answer, number of answers or points

7.9 UNTIL the results are visible, THE system SHALL show after the end of an attempt "تظهر النتيجة بتاريخ [date] في [time]، أو بعد ذلك." with the first moment at which this student can see them: the end of the exam, for an exam with a percentage plus 24 hours, or the end of the own makeup exam if it is later; after the release (QE 12.1) only the end of the own makeup exam. WHEN this moment has passed and the results still wait, it SHALL show "لم تظهر النتيجة بعد. ستجدها في هذه الصفحة عند ظهورها." THE texts SHALL NOT say or show that the results wait for a makeup exam or a request of another student

### Requirement 8: Changes during an Attempt

**User Story:** As a student in a running exam, I need to see a correction or a new time clearly so that I can react to it.

#### Acceptance Criteria

8.1 WHILE an attempt is open with a connection, THE page SHALL learn every change of this requirement with the next answer of the server, and at most 60 seconds after the change

8.2 WHEN admin corrects the text or an option of a question (QE 10.4), THE page SHALL show the new text, keep the student's answer, and show at this question "صحّحت الإدارة هذا السؤال. راجع إجابتك."

8.3 WHEN admin removes a question (QE 10.5), THE page SHALL take it out and show "أزالت الإدارة سؤالًا من الامتحان."; WHEN admin returns it, THE page SHALL show it in its old place with the old answer

8.4 WHEN admin adds a question after the first start, THE page SHALL show it as the last question with "أضافت الإدارة سؤالًا إلى الامتحان."; an attempt that has ended SHALL get no answer to it

8.5 WHEN admin changes only the correct answer or the difficulty, THE system SHALL send the student no sign of it

8.6 WHEN the deadline changes, THE page SHALL show the new remaining time and "تغيّر وقت الامتحان. ينتهي وقتك في [time]."

8.7 WHEN admin cancels the exam, THE system SHALL refuse further answers and show on the open page "أُلغي هذا الامتحان."; the time SHALL continue, so that after a restore (QE 10.10) the student can continue until the deadline, and later 3.5 applies

8.8 WHEN the student's enrollment ends early by leaving, removal, transfer or removal of the subject, THE system SHALL let a running attempt continue to its end and refuse a new start

8.9 WHEN the student's membership is marked "أُضيف بالخطأ", THE system SHALL refuse the student's next request for the attempt with the message of AS 20.4 and keep the attempt for admin

8.10 WHEN the student is deactivated, FA 5.2 SHALL end the session, the saved answers SHALL stay, and 3.4 and 3.5 SHALL apply; WHEN the student is reactivated before the deadline, the student can continue

### Requirement 9: Makeup Exams and the Attempt That Counts

**User Story:** As a student with a makeup exam, I need a new attempt that counts so that a problem in the first one does not decide my grade.

#### Acceptance Criteria

9.1 THE system SHALL allow each student at most one attempt in the exam itself and one in each makeup exam, also when the student has several enrollments in the offering or requests arrive at the same time

9.2 WHILE the student has a makeup exam that was not withdrawn, THE system SHALL let the student start only this makeup exam and not the exam itself; an attempt that is already running SHALL continue

9.3 WHEN the student has an earlier attempt, THE dialog of 2.4 SHALL also show "ستُحتسب محاولتك الجديدة فقط."; WHEN the earlier attempt is still running, the start SHALL end it with its saved answers

9.4 THE system SHALL use as the counting attempt the one that was started last, without attempts in withdrawn makeup exams; a makeup exam that the student did not start SHALL change nothing

9.5 WHEN admin withdraws a makeup exam during its attempt, THE system SHALL end the attempt, show on the open page "سحبت الإدارة هذا الامتحان التعويضي.", and use the earlier attempt again if there is one

9.6 THE system SHALL keep all attempts with their answers in the history, and show the ones that do not count only to admin

9.7 THE system SHALL choose the shuffled order of a makeup attempt again, independent of the earlier attempt

### Requirement 10: Points and Data for Other Specs

**User Story:** As the academy, we need one exact result for each student and exam so that all pages show the same one.

#### Acceptance Criteria

10.1 THE system SHALL give for each question all its points when the saved answer is the option that is correct now, and otherwise 0; there SHALL be no negative points

10.2 THE system SHALL calculate the points of an attempt as the exact sum over the questions that are in the exam now, and the highest possible points as the sum of the points of these questions, the same for every student

10.3 THE system SHALL count a question without an answer as 0, and leave removed questions out of both sums

10.4 WHEN admin corrects, removes, returns or adds a question or changes points, THE system SHALL use the new values for all attempts from the next request, without changing any answer (QE 10.6)

10.5 THE system SHALL have one single operation that returns for a student and an exam either the points and highest possible points of the counting attempt, or "no submission"; specs 8 and 9 SHALL use it, and while an own makeup exam has not ended it SHALL say that there is no visible result yet (GR 3.3)

10.6 THE system SHALL count every ended attempt as submitted, also one without answers, with 0 points; "no submission" SHALL mean that the student has no counting attempt

10.7 THE system SHALL connect each attempt to the enrollment through which the student started it (AS 21.9), or, for a makeup exam of a student without an open enrollment, to the latest one in the offering, and report it to the check of AS 21.12, so that warning W16 appears

10.8 THE system SHALL have one single check for "this student has an open exam in this subject": an own exam (1.2) whose own period has started and not ended, also after the student submitted it, or in which the student has a running attempt; after the release only an own makeup exam or a running attempt SHALL count. A cancelled exam SHALL count only WHILE the student has a running attempt in it, until its deadline, because admin can restore the exam and the student can then continue (8.7). The check SHALL also return the exam, its type and the latest end

10.9 THE system SHALL give exactly the results of these examples:

| # | Case | Result |
|---|------|--------|
| 1 | 3 questions with 1, 2 and 2.5 points. The first and third are right, the second is wrong | 3.5 of 5.5 |
| 2 | Example 1, then admin removes the second question | 3.5 of 3.5 |
| 3 | Example 1, then admin makes the student's option in the second question the correct one | 5.5 of 5.5 |
| 4 | Example 1, then admin adds a question with 1 point after the student submitted | 3.5 of 6.5 |
| 5 | The student started and saved no answer | 0 of 5.5 |
| 6 | The student never started | No submission |
| 7 | First attempt 3.5, makeup attempt 2 | 2 of 5.5 |
| 8 | First attempt 3.5, makeup exam not started, or withdrawn after its start | 3.5 of 5.5 |
| 9 | Duration 60 minutes, exam ends at 12:00, start at 11:30 | The attempt ends at 12:00 |

### Requirement 11: Results for the Student

**User Story:** As a student, I need to see my points and the correct answers after the release so that I learn from my mistakes.

#### Acceptance Criteria

11.1 WHEN the results are visible, THE exam page SHALL show from the next request "نقاطك: [points] من [total]", exact, with at most 2 decimals and without zeros at the end

11.2 THE page SHALL show below it all questions of the exam in the order of the counting attempt, each with its options, the words "إجابتك" and "الإجابة الصحيحة" beside the options they belong to, its points, and "إجابة صحيحة", "إجابة خاطئة" or "بلا إجابة", and, only with an own attempt, the button to report a wrong question (`practice-exams` 5.8)

11.3 WHEN the student has no attempt, THE page SHALL show "لم يُقدَّم الامتحان" and the questions with the correct answers in the order of the exam, without points of the student

11.4 WHILE a student has an own makeup exam that has not ended, THE system SHALL NOT show this student the results, questions or correct answers of any attempt in this exam, also when the exam is released and the student already submitted the makeup exam (QE 12.3)

11.5 WHEN a question was corrected, THE page SHALL show its corrected version; it SHALL NOT show removed questions

11.6 WHEN the student's enrollment ended early, THE system SHALL still show the results of own exams (1.2)

11.7 THE system SHALL NOT show the difficulty, the earlier attempts, or points, averages or numbers of other students

### Requirement 12: Attempts for Admin and Teachers

**User Story:** As an admin or teacher, I need to see who has started and finished so that I can help students and decide about makeup requests.

#### Acceptance Criteria

12.1 THE exam page of admin and of the teachers of the offering SHALL show "محاولات الطلاب", with each student's name, class and one state, the totals of all states, a search by name and filters by class and state, in pages of 20:

| Situation | State |
|-----------|-------|
| No attempt, and the own period has not ended | لم يبدأ |
| No attempt, and the own period has ended | لم يُقدَّم الامتحان |
| Running attempt | جارٍ |
| Submitted by the student | أرسل الإجابات |
| Ended in another way | انتهى الوقت |

12.2 THE system SHALL show for the counting attempt its start, its end, the number of saved answers, the time of the last saved answer, and "امتحان تعويضي" for a makeup attempt

12.3 WHEN an attempt has ended, THE system SHALL let admin and the teachers of the offering open it with the questions, the student's answers, the correct answers and the points, also before the release, then with the text "لم تظهر النتائج للطلاب بعد"; while it is running it SHALL show only the data of 12.2

12.4 THE system SHALL show teachers only the students of AS 19.3 and only counting attempts, without the data of AS 19.5

12.5 THE system SHALL show admin all students with an enrollment or an attempt, also after an enrollment ended early, all attempts of each student, the word "محتسبة" beside the one that counts, and the answers to removed questions (QE 10.5); the list of 12.1 SHALL show admin "حساب غير نشط" beside each student whose account is deactivated, and WHILE this student has a running attempt also "يستمر وقت المحاولة، وتُحتسب الإجابات المحفوظة. لا يستطيع الطالب المتابعة إلا إذا أُعيد تفعيل حسابه قبل نهاية الوقت." (8.10); teachers SHALL NOT get this

12.6 THE page of makeup requests (QE 11.9) and the student's academic record (AS 18.5) SHALL link admin to the attempts of the student

12.7 WHEN the list is empty, THE page SHALL show "لا يوجد طلاب في هذا الامتحان"

12.8 THE system SHALL NOT let anyone, also admin, change an answer, the start or the end of an ended attempt, or answer for a student

### Requirement 13: Secrecy

**User Story:** As the academy, we need no question or answer to leave the server too early so that each exam is fair.

#### Acceptance Criteria

13.1 THE system SHALL send the questions of an exam to a student only in a running attempt of this student or when the results are visible to this student (QE 12.5)

13.2 UNTIL the results are visible to a student, THE system SHALL NOT send this student a correct answer, a difficulty, points of the student, whether an answer is right, or whether a question is in the bank, new or used before, in any page, response, error message, address or file name

13.3 THE answer to a save or a submission SHALL have the same content and form for right and wrong answers, and THE system SHALL NOT calculate points in these requests, so that the response time shows nothing

13.4 WHEN shuffling is on, THE system SHALL NOT send the student data that shows the original order before the results are visible

13.5 THE system SHALL NOT let a browser, proxy or server cache store the pages and responses of this spec; after the attempt ended or the student logged out, the back button SHALL NOT show questions again

13.6 WHILE the own period has not started, THE system SHALL refuse a request for questions with the text of 2.5, and send no number or text that depends on their content except the number of questions and total points

13.7 THE system SHALL NOT write questions, options, chosen options or points in application logs, error reports or audit entries

### Requirement 14: Permissions

**User Story:** As the academy, we need every request checked on the server so that students can only take their own exams.

#### Acceptance Criteria

14.1 THE system SHALL allow only students to start, save and submit, and only for their own exams and attempts; teachers and admin SHALL use the preview (QE 9.10)

14.2 WHEN a user calls another action of this spec, THE system SHALL change nothing and return the error message of AS 20.2

14.3 WHEN a student requests an exam that is not an own exam (1.2), a draft, a cancelled exam or the attempt of another student, THE system SHALL return no data and show the message of AS 20.4, except the texts of 8.7 and 9.5 on a page that shows a running attempt, and the text of `practice-exams` 2.5 (10.8); an ID that does not exist SHALL get the same answer

14.4 WHEN a teacher requests attempts of an offering without an open assignment, THE system SHALL return no data and show the message of AS 20.4, also for a page that is already open when the assignment ends; WHEN admin opens an attempt that does not exist, it SHALL show the message of AS 18.11

14.5 WHEN a visitor without a valid session opens a page or calls an action of this spec, THE system SHALL apply AS 20.3, and 6.8 on an open exam page

14.6 THE system SHALL take the identity of the user from the session (AS 20.8), check role, exam and attempt in every request, also in each save, and send to the browser only the data that the page of that role shows

### Requirement 15: Accessibility

**User Story:** As a student who uses a keyboard, a screen reader or large text, I need to take the exam like everyone else so that I can show what I know.

#### Acceptance Criteria

15.1 THE system SHALL apply AS 18.9 to all pages of this spec, with one finger tap for each answer

15.2 THE student SHALL be able to do everything of Requirements 1 to 7 and 11 with the keyboard alone, with a visible focus, and choose options with the arrow keys

15.3 THE page SHALL tell screen readers the question with its number and options, which option is chosen, each change of the save state to or from the text of 6.1, and the texts of Requirements 7 and 8

15.4 WHEN 10, 5 and 1 minutes remain, THE page SHALL show and tell screen readers once "الوقت المتبقي: 10 دقائق", "الوقت المتبقي: 5 دقائق" and "الوقت المتبقي: دقيقة واحدة", without moving the focus; it SHALL NOT read the time every second

15.5 WHEN the student opens another question, THE page SHALL move the focus to it; no save, message or change SHALL move the focus or change the shown question, except the removal of that question

15.6 WHEN the text size of the browser is 200%, THE page SHALL show all content and buttons at a width of 360px without cut text or horizontal scrolling, and the remaining time and buttons SHALL NOT cover the question

15.7 THE system SHALL show the chosen option, the states and right or wrong as text or shape, not only as a color

### Requirement 16: Audit and Safe Changes

**User Story:** As an admin, I need to know when each student started and submitted so that I can answer complaints.

#### Acceptance Criteria

16.1 WHEN a change of this table is saved, THE system SHALL record an audit log entry in the same transaction (FA 14.16), and save no part of the change when the entry cannot be saved:

| Change | Action |
|--------|--------|
| A student started an exam or makeup exam | `exam_attempt_started` |
| A student submitted | `exam_attempt_submitted` |

16.2 THE system SHALL include in each entry the exam, the offering, the attempt and, if there is one, the makeup exam and the earlier attempt that the start ended (9.3), only as IDs

16.3 THE system SHALL record no audit entry for each saved answer or for an attempt that ended by its deadline; the attempt itself SHALL keep its start, its end, how it ended, and for each answer the server time of the last save

16.4 THE system SHALL never delete an attempt or an answer, and SHALL refuse in the database their deletion and any change of an answer after the attempt ended

16.5 THE system SHALL change data of this spec only through a submitted request; opening a page SHALL never change data, except that a running exam page tells the server that it is the page in use (6.7)

16.6 WHEN a submission and a save, the deadline, or a change of the exam arrive at the same time, THE system SHALL handle them one after the other, so that an ended attempt never gets another answer

16.7 THE development seed SHALL add a running attempt, a submitted one, one that ended by its deadline, one without answers, a makeup attempt that replaced an earlier one, and a released exam with results

### Requirement 17: Exam Link

**User Story:** As an admin or teacher, I need to send the link of a running exam to my groups so that every student reaches the exam with one tap.

#### Acceptance Criteria

17.1 THE system SHALL have one address for each exam, the same for all classes, students and makeup exams, that contains only the ID of the exam and no name, class, date or key

17.2 WHILE a published exam has started and not ended, THE exam page of admin and of the teachers of the offering SHALL show the buttons "مشاركة في واتساب" and "نسخ الرابط", with the text "[exam] - [subject]", "ينتهي بتاريخ [date] في [time]" and the address, each on its own line, and the rules of `results-publishing` 3.6 and 3.9 to 3.11

17.3 WHEN a student with a valid session opens the address, THE system SHALL show the exam page (1.7) with the button of 2.2; the address alone SHALL never start an attempt (2.4)

17.4 WHEN a person without a valid session opens the address, THE system SHALL show the login page and, after a successful login, the exam page in place of the dashboard, as an exception to FA 10.10 and FA 17.3; this SHALL also work after wrong tries

17.5 THE system SHALL return after a login only to an address of this site in exactly the form of 17.1, built again on the server from the checked ID; with anything else, for example the address of another site, it SHALL ignore the value and open the dashboard

17.6 THE address SHALL give no right to anybody: THE system SHALL take the student, class and enrollment from the session and the saved data, and answer a student for whom it is not an own exam (1.2), and an ID that does not exist, with 14.3

17.7 WHEN the address is opened before the start or after the end, THE exam page SHALL show the state of 1.4 and no start button

17.8 WHEN admin or a teacher of the offering opens the address, THE system SHALL show the exam in their own area; another teacher SHALL get the message of AS 20.4

17.9 WHEN a person or a program without a session opens the address, for example the link preview of WhatsApp, THE response SHALL be the same for every ID and contain nothing about the exam, also not whether it exists

### Requirement 18: Answering the Questions before the Exam

**User Story:** As a student, I need to answer the questions of the academy before my time starts so that they cost me no exam time.

#### Acceptance Criteria

18.1 WHEN the exam has questions of QE Requirement 16 and the student may start (2.1), THE system SHALL show them after "بدء الامتحان" on the page "قبل الامتحان", all together, in their order, with "مطلوب" beside each required one, however the student came to the exam

18.2 WHILE the student answers them, THE time of the attempt SHALL NOT run, and THE system SHALL send no question of the exam; THE page SHALL show the texts of 2.2 and 2.3, because the end of the own period does not move

18.3 WHEN the student chooses "متابعة إلى الامتحان" and an answer to a required question is missing (QE 16.3), THE system SHALL start nothing, keep what was entered, mark each of these questions and show "أجب عن الأسئلة المطلوبة للمتابعة"

18.4 WHEN all required answers are there, THE system SHALL ask with the dialog of 2.4 and, after the confirmation, save the answers and start the attempt in one change

18.5 THE system SHALL check the answers on the server and refuse a start without them, also for a direct request; WHEN admin changed the questions after the page was opened, it SHALL start nothing, show the new questions with the message of AS 20.10, and keep the answers that still fit

18.6 WHEN an answer to an open question has more than 1,000 characters, THE system SHALL refuse it with "النص أطول من الحد المسموح"

18.7 THE system SHALL ask once for each attempt, also for a makeup attempt, never again when the student continues, and SHALL NOT let anybody change these answers after the start

18.8 THE system SHALL show these answers only to admin: in the attempt (12.5), and for each question as a list with student, class and answer and a filter by class, in pages of 20; teachers and other students SHALL NOT get them

18.9 THE system SHALL show open answers as plain text, never write them in logs or audit entries, and never use them for points, grades or statistics

## Decisions

The project owner answered or accepted these on 2026-12-27.

| # | Question | Decision |
|---|----------|--------------------|
| 1 | The internet of a student stops during the exam. Does the time continue, and what about answers that reach the site only after the time is over? | The time continues, and late answers do not count, because the clock of a phone can be changed. All answers that reached the site before count. The student can ask for a makeup exam, and admin decides |
| 2 | May teachers and admin see the answers and points of a student who has finished, before the results are released? | Yes. They can then find a wrong question before the students see their results. Students see nothing before the release |
