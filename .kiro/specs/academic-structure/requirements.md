# Requirements Document

**Status:** draft, 2026-12-26. Reviewed by the project manager. Not approved until questions 16 to 20 and 22 in `docs/open-questions.md` are answered.

## Introduction

This specification covers the academic structure of الأكاديمية العلمية للعلوم الشرعية: academic years, semesters, subjects, classes, class subjects, offerings, teacher assignment, student enrollment, leaving and removal, repeating, the year result and moving to the next year.

It builds on `foundation-auth` and uses its accounts, permission checks, audit log, confirmation dialogs and message keys.

Books, lectures, attendance, exams, grades and recitation are built in later specs. This spec stores no grade, no pass mark and no pass or fail result per subject. Until spec 8 exists, admin records the year result of each student by hand (Requirement 13). Requirement 20 says what later specs use and the exact point where spec 8 connects the automatic move.

**Marks used in this document**

- [ASSUMPTION Q16] and [ASSUMPTION Q17]: based on the recommended answers in `docs/open-questions.md`. The project owner has not confirmed them yet.
- [OPEN n]: depends on point n in "Open points". The criterion describes the recommended answer, unless it says otherwise.

## Glossary

| Term | Arabic in the UI | Definition |
|------|------------------|------------|
| Academic year | العام الأكاديمي | A period with a start and end date, by default September 1 to June 30, for example 2026-2027 |
| Semester | الفصل الأول، الفصل الثاني | One of the two parts of an academic year, with its own dates |
| Study year | السنة الأولى، الثانية، الثالثة، الرابعة | One of the 4 years of the program |
| Subject | المادة | A course in the subject list. Each subject has a book (spec 3) |
| Class | الصف | A group of students in one academic year and one study year [OPEN 7] |
| Class subject | مادة الصف | A subject that a class takes in one semester, through one offering |
| Offering | المقرر | A subject taught in one semester of one academic year. It can serve several classes and have several teachers |
| Assignment | إسناد المعلم | The period in which a teacher teaches an offering |
| Main membership | طالب في الصف | The student belongs to the class for its study year |
| Subject-only membership | مواد محددة | The student takes only one or more single subjects with the class, for example a repeated subject |
| Enrollment | التسجيل في المقرر | A student takes an offering, through one class |
| Ended early | - | An enrollment or membership ended by leaving, removal, transfer to another class, or removal of the subject from the class |
| Active enrollment | - | Not ended early, and its semester has not ended |
| Completed enrollment | - | Not ended early, and its semester has ended or the year result is recorded. It does not mean "passed" |
| Counted study year | السنة المحتسبة | The study year that an enrollment counts for |
| Repeat | إعادة | An enrollment in a subject that the student already completed before |
| Left-out subject | مادة مؤجلة | A subject of the student's main class that the student has not taken and must take later |
| Year result | نتيجة السنة | Admin's decision for a main membership: ناجح (moves up) or لم ينجح (stays) |
| Placement | التسكين في صف | Adding a student with a year result to a class of a new academic year |

## Requirements

### Requirement 1: Academic Years and Semesters

**User Story:** As an admin, I need to set the dates of each academic year and its semesters so that classes and offerings belong to the right period.

#### Acceptance Criteria

1.1 WHEN admin opens the form for a new academic year, THE system SHALL fill in September 1 as the start date and June 30 of the following calendar year as the end date, and admin can change both

1.2 WHEN admin creates an academic year, THE system SHALL create exactly two semesters for it, الفصل الأول and الفصل الثاني

1.3 THE system SHALL require a start and end date for each semester; it SHALL fill in the start of semester 1 and the end of semester 2 from the year dates, and leave the other two dates for admin to enter

1.4 THE system SHALL name an academic year from the calendar years of its start and end dates, for example "2026-2027"

1.5 THE system SHALL treat every date as a full day in Asia/Hebron: a period starts at the beginning of its start date and ends at the end of its end date

1.6 WHEN an end date is not after its start date, THE system SHALL reject the request with error message "تاريخ النهاية يجب أن يكون بعد تاريخ البداية"

1.7 WHEN a semester has a date outside its academic year, THE system SHALL reject the request with error message "يجب أن تكون تواريخ الفصل ضمن العام الأكاديمي"

1.8 WHEN semester 2 does not start after semester 1 ends, THE system SHALL reject the request with error message "يجب أن يبدأ الفصل الثاني بعد نهاية الفصل الأول"

1.9 WHEN the dates overlap another academic year, THE system SHALL reject the request with error message "تتداخل التواريخ مع عام أكاديمي آخر"

1.10 WHEN admin changes the dates of a year or semester that already has enrollments, THE system SHALL ask for confirmation with message "يوجد طلاب مسجلون في هذه الفترة. هل تريد تغيير التواريخ؟"

1.11 THE system SHALL NOT end, change or delete any membership, enrollment or assignment because a date changed

1.12 THE system SHALL always allow admin to create classes of study year 1 in every academic year

1.13 WHILE an academic year has no class of study year 1, THE system SHALL show admin on that year's page the message "لا يوجد صف للسنة الأولى في هذا العام"

1.14 WHEN an academic year ends while main memberships are still open, THE system SHALL keep them open with the label حالي, and show admin the message "انتهى العام الأكاديمي ويوجد طلاب بلا نتيجة: [count]"

### Requirement 2: Subject List

**User Story:** As an admin, I need one list of subjects so that I can pick from it when I create a class.

#### Acceptance Criteria

2.1 WHEN admin submits a new subject with a name, THE system SHALL add it to the subject list

2.2 WHEN the subject name is empty, THE system SHALL reject the request with error message "اسم المادة مطلوب"

2.3 WHEN the subject name already exists, ignoring extra spaces, THE system SHALL reject the request with error message "اسم المادة مستخدم بالفعل"

2.4 WHEN admin renames a subject, THE system SHALL show the new name everywhere, including past classes

2.5 WHEN admin stops a subject ("إيقاف المادة"), THE system SHALL hide it from the list used to pick class subjects and SHALL NOT change classes and offerings that already have it

2.6 WHEN admin makes a stopped subject available again ("إعادة المادة"), THE system SHALL show it again in the list used to pick class subjects

2.7 THE system SHALL NOT provide a way to delete a subject

### Requirement 3: Classes

**User Story:** As an admin, I need to create classes at any time so that each group of students has its own class.

#### Acceptance Criteria

3.1 WHEN admin submits a new class with a name, an academic year and a study year (1 to 4), THE system SHALL create it with exactly that one academic year and one study year

3.2 THE system SHALL allow any number of classes for the same academic year and study year, for example رجال, نساء صباحي and نساء مسائي

3.3 THE system SHALL allow admin to create a class at any time, including in the middle of an academic year

3.4 WHEN the class name is empty, THE system SHALL reject the request with error message "اسم الصف مطلوب"

3.5 WHEN a class with the same name exists in the same academic year and study year, THE system SHALL reject the request with error message "يوجد صف بهذا الاسم في السنة نفسها"

3.6 THE system SHALL show the study year and academic year together with the class name wherever admin chooses a class

3.7 THE system SHALL allow admin to rename a class at any time

3.8 WHILE no student has ever had a membership in a class and it has no subjects, THE system SHALL allow admin to change its academic year and study year

3.9 WHEN admin changes the academic year or study year of a class that has subjects or ever had students, THE system SHALL reject the request with error message "لا يمكن تغيير سنة صف له مواد أو طلاب"

3.10 THE system SHALL NOT provide a way to delete a class

### Requirement 4: Class Subjects and Offerings

**User Story:** As an admin, I need to choose the subjects of each class in each semester, and share an offering between classes, so that students of several classes can study together.

#### Acceptance Criteria

4.1 WHEN admin creates a class, THE system SHALL let admin pick its subjects from the subject list for each of the two semesters

4.2 THE system SHALL allow a class to have fewer than 3 subjects in a semester, and to be created without subjects

4.3 WHEN a class would have more than 3 subjects in one semester, THE system SHALL reject the request with error message "لا يمكن إضافة أكثر من 3 مواد في الفصل الواحد"

4.4 WHEN admin adds a subject that the class already has in either semester, THE system SHALL reject the request with error message "المادة مضافة إلى هذا الصف بالفعل"

4.5 WHEN admin adds a subject to a class, THE system SHALL let admin choose between a new offering and an existing offering of the same subject in the same semester and academic year

4.6 WHEN an offering of the subject already exists in that semester, THE system SHALL show it with its classes and teachers before admin creates a new one

4.7 THE system SHALL allow one offering to serve several classes, including classes of different study years

4.8 THE system SHALL allow several offerings of the same subject in the same semester, for example with different teachers

4.9 WHEN a request connects a class to an offering of another academic year, semester or subject, THE system SHALL reject it with error message "المقرر لا يناسب هذا الصف"

4.10 WHEN admin adds a subject to a class that has students, THE system SHALL show the students with a main membership before saving and enroll the ones admin selects, by default all who have a free place in that semester

4.11 WHEN a student is not enrolled in a subject added under 4.10, THE system SHALL treat it as a left-out subject of that student

4.12 WHEN admin removes a class subject with active enrollments, THE system SHALL ask for confirmation with message "سينتهي تسجيل [count] من الطلاب في هذه المادة. هل تريد المتابعة؟"

4.13 WHEN admin confirms removing a class subject, THE system SHALL end the active enrollments made through that class with the reason "أزيلت المادة من الصف", and keep their records

4.14 WHEN admin removes a class subject from a class that shares its offering, THE system SHALL NOT change the enrollments made through the other classes

4.15 WHEN admin removes a class subject that has enrollments and whose semester has ended, THE system SHALL reject the request with error message "لا يمكن حذف مادة من فصل منتهٍ"

4.16 WHEN a class subject is removed from the class, THE system SHALL NOT treat it as a left-out subject of the students of that class

4.17 WHILE an offering serves no class, THE system SHALL keep it and its history, and accept no enrollments in it

### Requirement 5: Teacher Assignment

**User Story:** As an admin, I need to assign teachers to offerings so that each teacher can work with their own students.

#### Acceptance Criteria

5.1 WHEN admin assigns an active teacher to an offering, THE system SHALL record the assignment with its start date

5.2 THE system SHALL allow several teachers on one offering, all with the same rights

5.3 THE system SHALL allow an offering without a teacher and show admin the note "لا يوجد معلم" on it

5.4 WHEN the teacher already has an open assignment to the offering, THE system SHALL reject the request with error message "المعلم مسند إلى هذا المقرر بالفعل"

5.5 WHEN the selected account is not a teacher, THE system SHALL reject the request with error message "الحساب المختار ليس حساب معلم"

5.6 WHEN the selected teacher is deactivated, THE system SHALL reject the request with error message "الحساب غير نشط. أعد تفعيله أولًا"

5.7 WHEN admin removes a teacher from an offering and confirms, THE system SHALL end the assignment with its end date and keep the record

5.8 WHEN an assignment ends, THE system SHALL refuse the teacher's access to that offering from the next request

5.9 WHEN admin assigns a removed teacher to the same offering again, THE system SHALL create a new assignment and keep the old one in the history

5.10 WHEN a teacher's account is deactivated, THE system SHALL keep the teacher's assignments open and show "غير نشط" beside the name to admin

5.11 WHILE all teachers of an offering are deactivated, THE system SHALL show admin the note "لا يوجد معلم نشط" on it

5.12 WHEN a deactivated teacher is reactivated, THE system SHALL give access again to the offerings whose assignments are still open

### Requirement 6: Adding Students to a Class

**User Story:** As an admin, I need to add students to a class and its subjects in one step so that enrollment is fast and complete.

#### Acceptance Criteria

6.1 WHEN admin adds a student to a class, THE system SHALL create a main membership with its start date and enroll the student in the class subjects that admin selected

6.2 THE system SHALL select by default all subjects of the class whose semester has not ended

6.3 WHEN admin selects a subject whose semester has ended, THE system SHALL ask for confirmation with message "انتهى هذا الفصل. هل تريد التسجيل رغم ذلك؟"

6.4 THE system SHALL treat every class subject that was not selected, and that the student never completed before, as a left-out subject

6.5 WHEN a student already has an open main membership in any class, THE system SHALL reject adding a second one with error message "الطالب مسجل في صف آخر. انقله أو سجّل نتيجة سنته أولًا" [OPEN 1]

6.6 WHEN the selected account is not a student, THE system SHALL reject the request with error message "الحساب المختار ليس حساب طالب"

6.7 WHEN the selected student is deactivated, THE system SHALL reject the request with error message "الحساب غير نشط. أعد تفعيله أولًا"

6.8 THE system SHALL allow admin to select several students and add them to a class in one action

6.9 WHEN some of the selected students cannot be added, THE system SHALL add the others and show each refused student with the reason

6.10 WHEN a student who left a class is added to it again, THE system SHALL create a new membership and keep the old one in the history

6.11 WHEN a student with a subject-only membership in a class gets a main membership in the same class, THE system SHALL keep the existing enrollments

6.12 WHEN a student's account is deactivated, THE system SHALL keep the student's memberships and enrollments unchanged and show "غير نشط" beside the name to admin

### Requirement 7: Single Subjects

**User Story:** As an admin, I need to give a student any single subject so that the student can repeat a subject or take a subject of another year.

#### Acceptance Criteria

7.1 THE system SHALL allow admin to enroll any active student in any offering, whatever the study year of its classes or of the student

7.2 WHEN admin enrolls a student in a single subject, THE system SHALL require one of the classes served by that offering as the class the student attends with

7.3 WHEN the student has no open membership in that class, THE system SHALL create a subject-only membership in it

7.4 THE system SHALL allow a student to have subject-only memberships in several classes at the same time as the main membership

7.5 THE system SHALL allow a single subject for a student who has no main membership

7.6 WHEN a student already has an active or completed enrollment in the same subject in the same semester, THE system SHALL reject the request with error message "الطالب مسجل في هذه المادة بالفعل"

7.7 WHEN the subject is a repeat, THE system SHALL show admin "درس الطالب هذه المادة من قبل" with the earlier class and academic year before saving

7.8 WHEN admin selects a single subject whose semester has ended, THE system SHALL ask for the confirmation of 6.3

7.9 WHEN admin ends the last active enrollment of a subject-only membership and the membership has no completed enrollment, THE system SHALL end the membership with the same date and reason

7.10 WHEN all enrollments of a subject-only membership are completed or ended early, THE system SHALL let admin record its result by hand as ناجح or لم ينجح [OPEN 5]

### Requirement 8: Limit of 3 Subjects per Semester

**User Story:** As an admin, I need the system to enforce the limit of 3 subjects so that no student has more subjects than time slots.

#### Acceptance Criteria

8.1 THE system SHALL allow a student at most 3 enrollments in one semester of one academic year, over all classes and including repeats

8.2 THE system SHALL count active and completed enrollments toward the limit, and not count enrollments that ended early

8.3 WHEN a request would give a student more than 3 enrollments in a semester, THE system SHALL reject it for that student with error message "لا يمكن تسجيل الطالب في أكثر من 3 مواد في الفصل الواحد"

8.4 THE system SHALL apply the limit in every action that creates or reopens an enrollment: adding to a class, a single subject, a new class subject, transfer, placement and undo

8.5 WHEN several requests for the same student arrive at the same time, THE system SHALL accept at most 3 enrollments in the semester in total

8.6 THE system SHALL NOT offer admin a way to exceed the limit

8.7 WHEN a student has no free place in the semester, THE system SHALL show admin the student's current subjects of that semester, so that admin can choose which ones to keep

8.8 WHEN admin replaces a subject with another one for a student in one action, THE system SHALL save both changes or neither of them

### Requirement 9: Counted Study Year, Repeats and Left-out Subjects

**User Story:** As an admin, I need each enrollment to record its study year so that repeated and postponed subjects count toward the right year.

#### Acceptance Criteria

9.1 THE system SHALL record exactly one counted study year (1 to 4) for every enrollment

9.2 WHEN the enrollment is a repeat, THE system SHALL use the counted study year of the first completed enrollment in that subject, and admin cannot choose another one

9.3 WHEN 9.2 does not apply and the subject is on the student's list of left-out subjects, THE system SHALL use the study year of the class where it was left out

9.4 WHEN the enrollment comes from a main membership and neither 9.2 nor 9.3 applies, THE system SHALL use the study year of the class

9.5 WHEN the enrollment is a single subject and neither 9.2 nor 9.3 applies, THE system SHALL require admin to choose the counted study year, without a preselected value

9.6 WHEN admin submits such a single subject without a counted study year, THE system SHALL reject the request with error message "اختر السنة التي تُحتسب لها المادة"

9.7 WHILE an enrollment made under 9.5 is active, THE system SHALL allow admin to correct its counted study year

9.8 THE system SHALL link every repeat to the earlier enrollments of the student in that subject and keep them unchanged

9.9 THE system SHALL list the left-out subjects of each student with subject, study year and class where they were left out

9.10 WHEN a student gets an active or completed enrollment in a left-out subject, THE system SHALL remove the subject from the list

9.11 WHEN an enrollment under 9.10 ends early, THE system SHALL put the subject back on the list

9.12 WHEN admin ends one subject of a student who stays in the main class, THE system SHALL treat that subject as left out, unless the student completed it before

9.13 WHILE a study year has a left-out subject of the student, THE system SHALL show that study year to admin as "غير مكتملة"

9.14 THE system SHALL NOT list subjects of a class that the student left, was removed from or was transferred out of as left out

### Requirement 10: Leaving and Removal

**User Story:** As an admin, I need to end a student's membership or enrollment without deleting anything so that the history stays complete.

#### Acceptance Criteria

10.1 THE system SHALL offer admin two actions for a membership and for a single enrollment: "تسجيل مغادرة" (left) and "إزالة" (removed)

10.2 THE system SHALL require a written reason for both actions, and reject an empty one with error message "السبب مطلوب"

10.3 THE system SHALL fill in today as the end date, and allow admin to choose an earlier date that is not before the start date of the membership or enrollment

10.4 WHEN the end date is in the future or before the start date, THE system SHALL reject the request with error message "تاريخ المغادرة غير صحيح"

10.5 WHEN admin ends a membership, THE system SHALL end all its active enrollments, including those of a semester that has not started, with the same date and reason

10.6 WHEN admin ends a membership, THE system SHALL keep its completed enrollments as completed

10.7 WHEN admin ends a membership and the student has active enrollments through other classes, THE system SHALL keep them and list them in the confirmation dialog

10.8 WHEN admin ends a single enrollment of a main membership, THE system SHALL keep the membership and its other enrollments

10.9 THE system SHALL never delete a membership or an enrollment, and SHALL refuse deletion in the database

10.10 THE system SHALL show the label "غادر الصف" to the student for left, removed and transferred memberships

10.11 THE system SHALL show admin the exact action (مغادرة, إزالة or نقل), the written reason, the end date, and who recorded it

10.12 THE system SHALL never send the action, the written reason or the person who recorded it to a student or teacher, including in API responses

10.13 THE system SHALL end a membership or enrollment only through a Server Action submitted from a confirmation dialog; opening a page SHALL never change data

### Requirement 11: Correcting Mistakes

**User Story:** As an admin, I need to undo a wrong leaving or removal so that a mistake does not harm the student.

#### Acceptance Criteria

11.1 WHEN admin chooses "تراجع" on a left or removed membership and confirms, THE system SHALL open the same membership again, together with the enrollments that ended in the same action

11.2 WHEN admin chooses "تراجع" on a single enrollment that ended early, THE system SHALL open that enrollment again if its membership is open

11.3 WHEN an undo would break the limit of 3 subjects (8.3), the duplicate rule (7.6), the single main membership (6.5) or the active account rule (6.7), THE system SHALL reject the whole undo with the error message of that rule

11.4 WHEN a class subject was removed from the class after the enrollment ended, THE system SHALL leave that enrollment ended and tell admin "لم تعد هذه المادة ضمن مواد الصف: [subject]"

11.5 WHEN an undo succeeds, THE system SHALL show the student the label حالي again

11.6 THE system SHALL keep the original leaving or removal and the undo in the audit log

11.7 WHEN a student was added to a wrong class, THE system SHALL let admin correct it with transfer (Requirement 12) or removal; the wrong class stays on the student's page with the label "غادر الصف", because the brief hides no class [OPEN 3]

### Requirement 12: Transfer to Another Class

**User Story:** As an admin, I need to move a student to another class during the year so that the student continues without losing history.

#### Acceptance Criteria

12.1 WHEN admin transfers a student with an open main membership to another class of the same academic year, THE system SHALL end the old membership with the action نقل and open a main membership in the new class, with the same date

12.2 WHEN the new class is in another academic year, THE system SHALL reject the request with error message "يمكن النقل داخل العام الأكاديمي نفسه فقط"

12.3 WHEN both classes share an offering, THE system SHALL keep the student's enrollment in it without a break and connect it to the new class from the transfer date

12.4 WHEN both classes have the same subject in the same semester through different offerings, THE system SHALL end the old active enrollment and enroll the student in the offering of the new class

12.5 THE system SHALL link the two enrollments of 12.4, so that later specs can find attendance and grades from before the transfer [OPEN 6]

12.6 WHEN the old class has an active subject that the new class does not have, THE system SHALL end that enrollment

12.7 WHEN the new class has a subject that the old class does not have, THE system SHALL select it by default if its semester has not ended and the student has a free place

12.8 THE system SHALL keep completed enrollments of the old class as completed

12.9 THE system SHALL show admin what happens to each subject (stays, moves, ends, new) before admin confirms

12.10 THE system SHALL save the whole transfer or nothing

12.11 WHEN the new class has a different study year, THE system SHALL show both study years in the confirmation dialog

12.12 WHEN the transfer is refused by the limit of 3 subjects or the recitation check of Requirement 15, THE system SHALL change nothing and show the error message of that rule

### Requirement 13: Year Result

**User Story:** As an admin, I need to record the result of the year for each student so that the class gets the right label and the student can continue.

#### Acceptance Criteria

13.1 THE system SHALL let admin record one of two results for an open main membership: "ناجح: ينتقل إلى السنة التالية" or "لم ينجح: يبقى في السنة نفسها"

13.2 THE system SHALL NOT ask for or store any grade, percentage, or pass or fail result per subject in this step

13.3 WHEN admin records that the student moves up, THE system SHALL give the class the label ناجح, also when the student has a failed subject [ASSUMPTION Q17]

13.4 WHEN admin records that the student stays, THE system SHALL give the class the label لم ينجح [ASSUMPTION Q17]

13.5 WHEN a year result is recorded, THE system SHALL close the membership with the result date and treat its active enrollments as completed

13.6 WHEN admin records a result before semester 2 has ended, THE system SHALL ask for confirmation with message "لم ينتهِ الفصل الثاني بعد. هل تريد تسجيل النتيجة الآن؟"

13.7 THE system SHALL allow admin to select several students of a class and record the same result for them in one action

13.8 WHEN a membership ended by leaving, removal or transfer, THE system SHALL reject a year result for it with error message "غادر الطالب هذا الصف، ولا يمكن تسجيل نتيجة له"

13.9 WHEN the student has left-out subjects, THE system SHALL show them to admin before the result is saved, and SHALL NOT block the result

13.10 WHEN admin corrects a recorded result and confirms, THE system SHALL change the label and SHALL NOT change any later membership of the student

13.11 WHEN the student already has a later main membership, THE system SHALL show it in the confirmation dialog of 13.10, so that admin can also correct it with a transfer or removal

13.12 WHEN a student of study year 4 gets the result ناجح, THE system SHALL NOT ask for a new class

### Requirement 14: Moving to the New Year

**User Story:** As an admin, I need to place students in their class of the new academic year so that every student continues in the right year with the right subjects.

#### Acceptance Criteria

14.1 THE system SHALL show admin a list "طلاب بانتظار صف جديد" of students whose latest main membership has a year result and who have no later main membership, except students who passed study year 4

14.2 THE system SHALL show for each student on the list the old class, the result, the left-out subjects, and the reason for waiting when the move is blocked

14.3 THE system SHALL let admin set for each class its next class ("الصف التالي"): a class of the next study year in a later academic year [OPEN 2]

14.4 WHEN admin places a student with the result ناجح, THE system SHALL offer only classes of the next study year in a later academic year, with the next class of the old class already selected

14.5 WHEN admin places a student with the result لم ينجح, THE system SHALL offer only classes of the same study year in a later academic year, with none already selected

14.6 WHEN admin places a student, THE system SHALL show the subjects of the new class by semester and the subjects the student took before, and let admin choose which new subjects to keep and which subjects to repeat, within the limit of 3 per semester

14.7 WHEN admin places a student, THE system SHALL save the main membership, the chosen subjects and the repeats together or not at all

14.8 WHEN a student stays in the same study year, THE system SHALL let admin choose to repeat all subjects or only some of them

14.9 WHEN a student who stays does not repeat a subject that was completed before, THE system SHALL keep the old enrollment as the one that counts and SHALL NOT treat the subject as left out

14.10 THE system SHALL allow admin to place several students in one action when each of them takes all subjects of the selected class and no repeat

14.11 WHEN no suitable class exists yet, THE system SHALL keep the student on the list and show the message "لا يوجد صف مناسب في العام الجديد"

14.12 WHEN a student on the list is deactivated, THE system SHALL show the student only under the filter "غير نشط" and refuse placement with the error message of 6.7

### Requirement 15: Entry to Study Year 3

**User Story:** As an admin, I need the system to block year 3 until the recitations are passed so that the academy's rule is always followed.

#### Acceptance Criteria

15.1 THE system SHALL refuse every new main membership in a class of study year 3 until all 4 recitations of study years 1 and 2 are passed, including for admin [ASSUMPTION Q16]

15.2 THE system SHALL apply the same check to a class of study year 4, so that the rule cannot be bypassed [ASSUMPTION Q16]

15.3 WHEN the check fails, THE system SHALL reject the request with error message "لا يمكن الانتقال إلى السنة الثالثة قبل اجتياز تسميع الحزب في الفصول الأربعة للسنتين الأولى والثانية" [ASSUMPTION Q16]

15.4 WHEN the check fails for a student who passed study year 2, THE system SHALL keep the label ناجح on the old class and show the student on the waiting list with the reason "بانتظار اجتياز تسميع الحزب" [ASSUMPTION Q16]

15.5 THE system SHALL allow admin to give a blocked student single subjects, including subjects of study year 3 [ASSUMPTION Q16]

15.6 Until spec 8 provides recitation results, THE system SHALL let admin confirm by hand for one student: "أؤكد أن الطالب اجتاز تسميع الحزب في الفصول الأربعة للسنتين الأولى والثانية" [OPEN 4]

15.7 THE system SHALL record who made the confirmation of 15.6 and when, and SHALL treat a student without it as blocked

15.8 WHEN admin withdraws a confirmation made by mistake, THE system SHALL block later main memberships again and SHALL NOT end existing ones

15.9 THE system SHALL apply the check in every action that creates or reopens a main membership: adding, transfer, placement and undo

### Requirement 16: Class Labels

**User Story:** As a student, I need a clear label on each class so that I know my status in it.

#### Acceptance Criteria

16.1 THE system SHALL show exactly one label for each class on a student's page:

| Situation | Label |
|-----------|-------|
| The membership is open and has no result | حالي |
| Result: moves up | ناجح |
| Left, removed or transferred | غادر الصف |
| Result: stays | لم ينجح |

16.2 WHEN a student had several memberships in the same class, THE system SHALL show the student the class once with the label of the latest membership, and show admin all of them with their dates

16.3 WHEN a student repeats a year or a subject with another class, THE system SHALL show both the old and the new class, each with its own label

16.4 THE system SHALL show a class with a subject-only membership together with the names of the subjects the student takes there

16.5 THE system SHALL show every label as text, not only as a color

### Requirement 17: Admin Pages

**User Story:** As an admin, I need clear pages for the academic structure so that I can manage it from my phone.

#### Acceptance Criteria

17.1 THE system SHALL provide admin pages for academic years, subjects, classes, one class, one offering, one student's academic record, and students waiting for a new class, with links from the admin dashboard

17.2 THE classes page SHALL show the current academic year by default, or the next one when no year is current, and let admin filter by academic year and study year

17.3 THE class page SHALL show the subjects of each semester with their offerings and teachers, and the students with label, membership type and number of subjects

17.4 THE offering page SHALL show its subject, semester, classes, open and ended teacher assignments, and students with their class

17.5 THE student's academic record SHALL show all memberships and enrollments with dates, labels, reasons, counted study years, repeats and left-out subjects

17.6 THE student's academic record SHALL be linked from the student's account in the accounts page

17.7 THE system SHALL show lists of students, classes and offerings in pages of 20, with search by name for students

17.8 THE system SHALL let admin search students by full name or phone number when adding them, and show the masked ID number (****1234) to tell equal names apart

17.9 THE system SHALL show all pages of this spec at a width of 360px without horizontal scrolling, with touch targets of at least 44×44px

17.10 WHEN a list is empty, THE system SHALL show a short Arabic text that says so, for example "لا يوجد طلاب في هذا الصف"

17.11 WHEN admin opens a class, offering or student record that does not exist, THE system SHALL show the message "الصفحة غير موجودة"

### Requirement 18: Teacher and Student Pages

**User Story:** As a teacher or student, I need to see only what belongs to me so that I find my work quickly and other people's data stays private.

#### Acceptance Criteria

18.1 THE system SHALL show a teacher on the page "مقرراتي" only the offerings with an open assignment of that teacher, with subject, semester, academic year, classes and number of students

18.2 WHEN a teacher has no open assignment, THE system SHALL show the message "لا توجد مقررات مسندة إليك حاليًا"

18.3 WHEN a teacher opens an assigned offering, THE system SHALL show the full name and class of its students whose enrollment did not end early, in pages of 20 with search by name and a filter by class

18.4 THE system SHALL NOT show a teacher the phone number, any part of the ID number, other subjects, past classes or left-out subjects of a student [OPEN 8]

18.5 THE system SHALL show a student on the page "صفوفي" every class the student was ever in, newest academic year first, with class name, study year, academic year and label

18.6 WHEN a student opens one of their classes, THE system SHALL show the subjects the student took or takes there

18.7 THE system SHALL show a student on the page "موادي الحالية" their active enrollments, grouped by semester with its dates, with subject and class

18.8 WHEN an enrollment is a repeat, THE system SHALL show the student the word "إعادة" and the counted study year beside the subject

18.9 WHEN the student has left-out subjects, THE system SHALL show them to the student under the title "مواد مؤجلة"

18.10 WHEN a student has no active enrollment, THE system SHALL show the message "لا توجد مواد حالية"

18.11 WHEN a student was never in a class, THE system SHALL show the message "لم تُسجَّل في أي صف بعد"

18.12 THE system SHALL NOT show a student the names or number of other students

### Requirement 19: Permissions and Safe Changes

**User Story:** As the system, I need to check every request on the server so that nobody sees or changes data without permission.

#### Acceptance Criteria

19.1 THE system SHALL allow only admin to run any action that creates or changes data in this spec

19.2 WHEN a teacher or student calls such an action, THE system SHALL change nothing and return error message "ليس لديك صلاحية لتنفيذ هذا الإجراء"

19.3 WHEN a visitor without a valid session opens a page or calls an action of this spec, THE system SHALL redirect to /login and return no data

19.4 WHEN a teacher or student opens an admin page of this spec, THE system SHALL show the message "ليس لديك صلاحية للوصول إلى هذه الصفحة"

19.5 WHEN a teacher requests an offering without an open assignment to it, THE system SHALL refuse with the message of 19.4

19.6 WHEN a student requests a class in which the student never had a membership, THE system SHALL refuse with the message of 19.4

19.7 WHEN a teacher or student requests an ID that does not exist, THE system SHALL answer exactly as in 19.5 and 19.6, so that nobody can find valid IDs by guessing

19.8 THE system SHALL take the identity of the teacher or student from the session, never from the URL or the form

19.9 WHEN the same request is submitted twice, THE system SHALL make the change only once

19.10 WHEN the data changed after admin opened the page, so that the action is no longer valid, THE system SHALL change nothing and show the message "تغيّرت البيانات. حدّث الصفحة وحاول مرة أخرى"

19.11 THE system SHALL refuse a second open main membership, a duplicate enrollment and a duplicate assignment also when the requests arrive at the same time

### Requirement 20: Audit and Data for Later Specs

**User Story:** As the project team, we need complete history and clear connection points so that later specs use this data without changing its rules.

#### Acceptance Criteria

20.1 WHEN a change of this spec is saved, THE system SHALL record an audit log entry in the same transaction as the change, with one of these actions:

| Area | Actions |
|------|---------|
| Academic years | `academic_year_created`, `academic_year_updated` |
| Subjects | `subject_created`, `subject_updated` |
| Classes | `class_created`, `class_updated`, `class_subject_added`, `class_subject_removed` |
| Teachers | `teacher_assigned`, `teacher_unassigned` |
| Class memberships | `class_student_added`, `class_student_left`, `class_student_removed`, `class_student_restored`, `class_student_transferred` |
| Enrollments | `enrollment_created`, `enrollment_ended`, `enrollment_restored`, `enrollment_study_year_changed` |
| Year result | `year_result_recorded`, `year_result_changed` |
| Recitation confirmation | `recitation_confirmed`, `recitation_confirmation_withdrawn` |

20.2 THE system SHALL include in each entry the affected student or teacher, the class or offering, the old and new values, and the reason and date if there are any

20.3 WHEN one action changes several students, THE system SHALL record a separate entry for each student

20.4 WHEN the audit entry cannot be saved, THE system SHALL save no part of the change

20.5 THE system SHALL NOT write phone numbers or any part of ID numbers in these entries

20.6 THE system SHALL be able to answer for any student and class or offering: never a member, current, passed, failed, or left with the end date, so that later specs apply these rules:

| Status | Books of the class | Own old grades and attendance | New lectures and official exams |
|--------|--------------------|-------------------------------|---------------------------------|
| Current | Yes | Yes | Yes |
| Passed or failed | Yes | Yes | The class is finished |
| Left, removed or transferred | Yes | Yes | No, nothing added after the end date |
| Never a member | No | No | No |

20.7 THE system SHALL keep a subject connected to a past class of the student also when it was later removed from that class, so that spec 3 can show its book

20.8 THE system SHALL keep for each enrollment the offering, the class, the counted study year, the start and end dates and the links between repeats, so that specs 5 to 9 can connect attendance, exams, grades and class messages to it

20.9 THE system SHALL have one single operation that records a year result and one that places a student, both used by the admin pages and later by spec 8, with the same checks and audit entries

20.10 THE system SHALL have one single recitation check for Requirement 15, whose source is the confirmation by hand (15.6) until spec 8 replaces it with the recorded recitation results

**Where spec 8 connects**

This text is for the design. It adds no work to this spec.

1. The connection point is the moment when the last subject grade of a student's main class is released.
2. If no subject is failed, spec 8 calls the operations of 20.9: result ناجح, then placement in the next class with all its subjects. No admin action is needed.
3. If the next class is missing, the recitation check fails or the account is deactivated, the student stays on the waiting list of 14.1 with the reason.
4. If a subject is failed, spec 8 changes nothing by itself. It shows admin the failed subjects, and admin records the result (13.1) and does the placement (14.6).
5. A left-out subject is not a failed subject, so it does not stop the automatic move. Its study year stays unfinished.
6. Spec 8 also sets the result of subject-only memberships (7.10) from the released grades [OPEN 5].

## Open Points

The recommended answers are used above where marked. The project manager decided points 1, 5 and 7 as recommended. Points 2, 3, 4, 6 and 8 are questions 18 to 22 in `docs/open-questions.md`.

| # | Question | Recommended answer |
|---|----------|--------------------|
| 1 | Can a student be a full member of two classes at the same time? | No. One main class at a time. Single subjects with other classes are always possible. |
| 2 | Which class of the new year does an automatically moved student join? The brief does not say, and there can be several per study year. | Admin sets the "next class" once for each old class (for example men to men). Without it, the student waits on a list until admin chooses. |
| 3 | A student is added to a wrong class by mistake. Must the student see that class and its books forever? | No. Add a third reason, "أُضيف بالخطأ", allowed only while the student has no attendance, exam or grade there. The record stays for admin, and the student does not see the class. Until this is answered, 11.7 follows the brief. |
| 4 | When the site starts, some students are already in years 2, 3 and 4. Their old results and recitations are not in the site. How do they start? | Admin adds them directly to their class. For years 3 and 4, admin confirms the old recitations by hand (15.6), and this stays possible after spec 8 only for study years finished before the site started. Old grades are not entered, and spec 8 must decide how the overall grade treats them. |
| 5 | A student takes 2 single subjects with the same class, passes one and fails the other. Which label does that class get? | لم ينجح, because one subject still has to be repeated. ناجح only when all of them are passed. |
| 6 | A student changes class in the middle of a semester, and the new class has a different offering of the same subject. What happens to the midterm grade and activities? | They move with the student to the new offering, and admin can correct them. Needed before spec 8, not now. |
| 7 | Which Arabic word is used for a class? The brief's label says "الصف", and `product.md` says "شعبة". | "الصف" everywhere, to match the label "غادر الصف". |
| 8 | May teachers see the phone numbers of their students? | No, only the name and class. The brief does not ask for more. |
