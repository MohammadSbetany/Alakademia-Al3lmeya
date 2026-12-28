# Requirements Document

**Status:** approved by the project manager, 2026-12-26, with the project owner's answers 14 to 22 in `docs/open-questions.md`. Corrected on the same day while designing: start and transfer dates, late recording, left-out subjects.

## Introduction

This specification covers the academic structure of الأكاديمية العلمية للعلوم الشرعية: academic years, semesters, subjects, classes, class subjects, offerings, teacher assignment, student enrollment, leaving and removal, repeating, the year result, the year 3 recitation and moving to the next year.

It builds on `foundation-auth` and uses its accounts, permission checks, audit log, confirmation dialogs and message keys.

Academic rules never block admin: the site warns, admin confirms, and the change is saved and audited (Requirement 1). Data protection still refuses some requests, for example exact duplicates and impossible dates.

Books, lectures, attendance, exams, grades and the semester recitations are built in later specs. This spec stores no grade, no pass mark and no pass or fail result per subject. Spec 8 records the year result and moves the student by itself when all grades are released and passed. In every other case admin records the result by hand (Requirement 14). Requirement 21 says what later specs use and the exact point where spec 8 connects the automatic move.

## Glossary

| Term | Arabic in the UI | Definition |
|------|------------------|------------|
| Academic year | العام الأكاديمي | A period with a start and end date, by default September 1 to June 30, for example 2026-2027 |
| Semester | الفصل الأول، الفصل الثاني | One of the two parts of an academic year, with its own dates |
| Study year | السنة الأولى، الثانية، الثالثة، الرابعة | One of the 4 years of the program |
| Subject | المادة | A course in the subject list. Each subject has a book (spec 3) |
| Class | الصف | A group of students in one academic year and one study year |
| Class subject | مادة الصف | A subject that a class takes in one semester, through one offering |
| Offering | المقرر | A subject taught in one semester of one academic year. It can serve several classes and have several teachers |
| Assignment | إسناد المعلم | The period in which a teacher teaches an offering |
| Main membership | طالب في الصف | The student belongs to the class for its study year. A student has at most one open main membership |
| Subject-only membership | مواد محددة | The student takes only one or more single subjects with the class, for example a repeated subject |
| Enrollment | التسجيل في المقرر | A student takes an offering, through one class |
| Ended early | - | A membership or enrollment ended by leaving, removal, transfer, the mark "أُضيف بالخطأ", or removal of the subject from the class |
| Active enrollment | - | Not ended early, and not completed |
| Completed enrollment | - | Not ended early, and its semester has ended, the year result is recorded, or its membership ended early on or after the last day of the semester. It does not mean "passed" |
| Counted study year | السنة المحتسبة | The study year that an enrollment counts for |
| Repeat | إعادة | An enrollment in a subject that the student already completed before |
| Left-out subject | مادة مؤجلة | A subject of the student's main class that the student has not taken and must take later |
| Year result | نتيجة السنة | Admin's decision for a main membership: ناجح (moves up) or لم ينجح (stays) |
| Placement | الإضافة إلى صف | Adding a student with a year result to a class of a new academic year |
| Year 3 recitation | تسميع السنة الثالثة | Reciting 2 juz' (40 Quran pages) in one session, needed to move from year 2 to year 3. It is separate from the semester recitation (تسميع الحزب, spec 8) |
| Warning | تنبيه | A message about a broken rule that admin can confirm to continue |
| Automatic change | - | A change made by the system without an admin confirmation, for example the automatic move from spec 8 |

## Requirements

### Requirement 1: Rule Warnings

**User Story:** As an admin, I need a clear warning when I break a rule, and the choice to continue, so that the site helps me but never blocks me.

#### Acceptance Criteria

1.1 WHEN an admin action meets a situation of the table in 1.2, THE system SHALL save nothing and show a dialog with the title "تنبيه", the warning text, the question "هل تريد المتابعة؟" and the buttons "متابعة" and "رجوع"

1.2 THE system SHALL use these warnings and texts. [count:subject] is the number together with the right form of its noun: مادة واحدة, مادتان, 5 مواد, 11 مادة:

| Code | Situation | Text |
|------|-----------|------|
| W1 | The student gets more than 3 subjects in a semester | سيصبح لدى الطالب [count:subject] في هذا الفصل، والحد المعتاد 3 مواد. |
| W2 | The class gets more than 3 subjects in a semester | سيصبح لدى الصف [count:subject] في [semester]، والحد المعتاد 3 مواد. |
| W3 | The class already has the subject in its other semester | مادة [subject] موجودة في الفصل الآخر لهذا الصف. |
| W4 | The semester of the subject has ended | انتهى هذا الفصل الدراسي. |
| W5 | A class subject with active enrollments is removed | سينتهي تسجيل طلاب الصف في هذه المادة. عدد الطلاب: [count]. |
| W6 | The study year or academic year changes for a class with subjects or students | لهذا الصف مواد أو طلاب، وسيشملهم هذا التغيير. |
| W7 | Dates change for a period with enrollments | يوجد طلاب مسجلون في هذه الفترة. عدد الطلاب: [count]. |
| W8 | The student already takes the subject in the same semester through another offering | الطالب مسجل في هذه المادة في مقرر آخر في الفصل نفسه. |
| W9 | The selected teacher or student is deactivated | هذا الحساب غير نشط، ولا يستطيع صاحبه الدخول إلى الموقع. |
| W10 | The student has an open main membership in another class | الطالب مسجل في صف آخر: [class]. سيُنقل منه، وستظهر له عبارة «غادر الصف» على ذلك الصف. |
| W11 | The student goes to year 3 without a passed year 3 recitation | لم يُسجَّل اجتياز الطالب لتسميع السنة الثالثة (جزءان في جلسة واحدة). |
| W12 | The student is transferred to a class of another academic year | الصف الجديد في عام أكاديمي آخر. |
| W13 | A year result is recorded before semester 2 has ended | لم ينتهِ الفصل الثاني بعد. |
| W14 | A year result is recorded for a student who left the class | غادر الطالب هذا الصف. ستصبح العبارة الظاهرة له «[label]» بدلًا من «غادر الصف». |
| W15 | The chosen class does not follow the year result | حسب نتيجة الطالب، الصف المتوقع في [study year] في عام أكاديمي لاحق. |
| W16 | "أُضيف بالخطأ" is chosen for a student with attendance, an exam or a grade in the class | للطالب حضور أو امتحانات أو علامات في هذا الصف، ولن يراها بعد هذا التغيير. |
| W17 | A year result changes while the student has a later main membership | للطالب صف أحدث: [class]. لن يتغير تسجيله فيه. |
| W18 | Admin chooses another counted study year than the one from 10.2 to 10.4 | تُحتسب هذه المادة عادةً في [study year]. |
| W55 | The student would be in two main classes on the same days (7.18) | الطالب مسجل في صف «[class]» أيضًا من [from] إلى [to]، وسيظهر في كشف حضور الصفين في هذه الأيام. |

1.3 WHEN admin chooses "متابعة", THE system SHALL save the change

1.4 WHEN admin chooses "رجوع", THE system SHALL change nothing, record no audit entry and keep the values that admin entered

1.5 WHEN one action has several warnings, THE system SHALL show all of them in one dialog with one confirmation

1.6 WHEN one action changes several students, THE system SHALL list the warnings under each student's name, and admin can take students out of the action before confirming

1.7 THE system SHALL check the rules on the server, so that a request without a confirmation returns the warnings and saves nothing

1.8 THE system SHALL accept a confirmation only for the same warnings and numbers that admin saw; WHEN they are different at the moment of saving, THE system SHALL save nothing and show the new warnings

1.9 WHEN a change is saved after a warning, THE system SHALL write in its audit entry the codes, shown numbers and names of the confirmed warnings

1.10 WHEN a request must be refused for data protection, THE system SHALL show only the error message, without a way to continue

1.11 WHEN an automatic change meets any situation of 1.2 except W13, THE system SHALL NOT make the change. W24 does not stop it either (spec 5, 1.7)

1.12 THE system SHALL accept a confirmation of a warning only from an admin

1.13 THE system SHALL show admin a list of the times that an admin continued after a warning, the newest first, 25 on a page, and nothing can be changed there

1.14 Each time SHALL have the date and time, the name of the admin, the action, the texts of the warnings as the dialog showed them, and a link to what was changed when a page for it exists

1.15 WHEN one confirmation was about several students, THE system SHALL show it once for each action and offering, with the number of students and without their names

1.16 Admin SHALL be able to filter the list by days, both included, and by the kind of warning

1.17 THE system SHALL show nothing else of the audit log there: no entry without a warning, no automatic change, no other field of an entry (such as a reason, an old or new value or the IP address), no phone number and no ID number. Teachers and students cannot open it

### Requirement 2: Academic Years and Semesters

**User Story:** As an admin, I need to set the dates of each academic year and its semesters so that classes and offerings belong to the right period.

#### Acceptance Criteria

2.1 WHEN admin opens the form for a new academic year, THE system SHALL fill in September 1 as the start date and June 30 of the following calendar year as the end date, and admin can change both

2.2 WHEN admin creates an academic year, THE system SHALL create exactly two semesters for it, الفصل الأول and الفصل الثاني

2.3 THE system SHALL require a start and end date for each semester; it SHALL fill in the start of semester 1 and the end of semester 2 from the year dates, and leave the other two dates for admin to enter

2.4 THE system SHALL name an academic year from the calendar years of its start and end dates, for example "2026-2027"

2.5 THE system SHALL treat every date as a full day in Asia/Hebron: a period starts at the beginning of its start date and ends at the end of its end date. An end at exactly 00:00, such as the end of an exam, belongs to the day before: on the new day nothing of it happened

2.6 WHEN an end date is not after its start date, THE system SHALL reject the request with error message "تاريخ النهاية يجب أن يكون بعد تاريخ البداية"

2.7 WHEN a semester has a date outside its academic year, THE system SHALL reject the request with error message "يجب أن تكون تواريخ الفصل ضمن العام الأكاديمي"

2.8 WHEN semester 2 does not start after semester 1 ends, THE system SHALL reject the request with error message "يجب أن يبدأ الفصل الثاني بعد نهاية الفصل الأول"

2.9 WHEN the dates overlap another academic year, THE system SHALL reject the request with error message "تتداخل التواريخ مع عام أكاديمي آخر"

2.10 WHEN admin changes the dates of a year or semester that has enrollments, THE system SHALL show warning W7

2.11 THE system SHALL NOT end, change or delete any membership, enrollment or assignment because a date changed

2.12 THE system SHALL always allow admin to create classes of study year 1 in every academic year

2.13 WHILE an academic year has no class of study year 1, THE system SHALL show admin on that year's page the message "لا يوجد صف للسنة الأولى في هذا العام"

2.14 WHEN an academic year ends while main memberships are still open, THE system SHALL keep them open with the label حالي, and show admin the message "انتهى العام الأكاديمي ويوجد طلاب بلا نتيجة. عددهم: [count]"

### Requirement 3: Subject List

**User Story:** As an admin, I need one list of subjects so that I can pick from it when I create a class.

#### Acceptance Criteria

3.1 WHEN admin submits a new subject with a name, THE system SHALL add it to the subject list

3.2 WHEN the subject name is empty or has no letter or digit, THE system SHALL reject the request with error message "اسم المادة مطلوب"

3.3 WHEN the subject name already exists, ignoring extra spaces, THE system SHALL reject the request with error message "اسم المادة مستخدم بالفعل"

3.4 WHEN admin renames a subject, THE system SHALL show the new name everywhere, including past classes

3.5 WHEN admin stops a subject ("إيقاف المادة"), THE system SHALL hide it from the list used to pick class subjects and SHALL NOT change classes and offerings that already have it

3.6 WHEN admin makes a stopped subject available again ("إعادة المادة إلى القائمة"), THE system SHALL show it again in the list used to pick class subjects

3.7 THE system SHALL NOT provide a way to delete a subject, except an empty one (Requirement 22)

### Requirement 4: Classes

**User Story:** As an admin, I need to create classes at any time so that each group of students has its own class.

#### Acceptance Criteria

4.1 WHEN admin submits a new class with a name, an academic year and a study year (1 to 4), THE system SHALL create it with exactly that one academic year and one study year

4.2 THE system SHALL allow any number of classes for the same academic year and study year, for example رجال, نساء صباحي and نساء مسائي

4.3 THE system SHALL allow admin to create a class at any time, including in the middle of an academic year

4.4 WHEN the class name is empty or has no letter or digit, THE system SHALL reject the request with error message "اسم الصف مطلوب"

4.5 WHEN a class with the same name exists in the same academic year and study year, THE system SHALL reject the request with error message "يوجد صف بهذا الاسم في السنة نفسها"

4.6 THE system SHALL show the study year and academic year together with the class name wherever admin chooses a class

4.7 THE system SHALL allow admin to change the name, study year and academic year of a class at any time

4.8 WHEN admin changes the study year or academic year of a class that has subjects or ever had students, THE system SHALL show warning W6

4.9 WHEN the study year of a class changes, THE system SHALL change the counted study year of the enrollments that took it from this class (10.4)

4.10 WHEN the academic year of a class changes, THE system SHALL move its offerings to the same semester of the new academic year, together with their enrollments and assignments, and show warnings W1 and W8 for each student they concern

4.11 WHEN the academic year of a class changes and one of its offerings also serves another class, or has active or completed enrollments through another class, THE system SHALL reject the request with error message "بعض مقررات الصف مشتركة مع صف آخر. أزل المواد المشتركة أولًا"

4.12 THE system SHALL NOT provide a way to delete a class, except an empty one (Requirement 22)

### Requirement 5: Class Subjects and Offerings

**User Story:** As an admin, I need to choose the subjects of each class in each semester, and share an offering between classes, so that students of several classes can study together.

#### Acceptance Criteria

5.1 WHEN admin creates a class, THE system SHALL let admin pick its subjects from the subject list for each of the two semesters

5.2 THE system SHALL allow a class to have fewer than 3 subjects in a semester, and to be created without subjects

5.3 WHEN a class would have more than 3 subjects in one semester, THE system SHALL show warning W2

5.4 WHEN admin adds a subject that the class already has in the same semester, THE system SHALL reject the request with error message "المادة مضافة إلى هذا الفصل بالفعل"

5.5 WHEN admin adds a subject that the class already has in the other semester, THE system SHALL show warning W3

5.6 WHEN admin adds a subject to a class, THE system SHALL let admin choose between a new offering and an existing offering of the same subject in the same semester and academic year, with the new offering first and selected until admin chooses another one, also after a change of the subject, the semester or the academic year

5.7 WHEN an offering of the subject already exists in that semester, THE system SHALL show it with its classes and teachers before admin creates a new one, with a note that an existing offering is only for classes that study together, because they share the teacher, the lectures and the exams

5.8 THE system SHALL allow one offering to serve several classes, including classes of different study years

5.9 THE system SHALL allow several offerings of the same subject in the same semester, for example with different teachers

5.10 WHEN a request connects a class to an offering of another academic year, semester or subject, THE system SHALL reject it with error message "المقرر لا يناسب هذا الصف"

5.11 WHEN admin adds a subject to a class that has students, THE system SHALL show the students with an open main membership before saving and enroll the ones admin selects, by default all who have fewer than 3 subjects in that semester

5.12 WHEN admin removes a class subject that has active enrollments, THE system SHALL show warning W5

5.13 WHEN admin adds a class subject to a semester that has ended, or removes one that has enrollments from it, THE system SHALL show warning W4

5.14 WHEN a class subject is removed, THE system SHALL end the active enrollments made through that class with the reason "أُزيلت المادة من الصف", keep completed enrollments as completed, and keep all records

5.15 WHEN admin removes a class subject from a class that shares its offering, THE system SHALL NOT change the enrollments made through the other classes

5.16 WHILE an offering serves no class, THE system SHALL keep it and its history

### Requirement 6: Teacher Assignment

**User Story:** As an admin, I need to assign teachers to offerings so that each teacher can work with their own students.

#### Acceptance Criteria

6.1 WHEN admin assigns a teacher to an offering, THE system SHALL record the assignment with its start date; it SHALL fill in today, and allow admin to choose an earlier date

6.2 THE system SHALL allow several teachers on one offering, all with the same rights

6.3 THE system SHALL allow an offering without a teacher and show admin the note "لا يوجد معلم" on it

6.4 WHEN the teacher already has an open assignment to the offering, THE system SHALL reject the request with error message "المعلم مسند إلى هذا المقرر بالفعل"

6.5 WHEN the selected account is not a teacher, THE system SHALL reject the request with error message "الحساب المختار ليس حساب معلم"

6.6 WHEN the selected teacher is deactivated, THE system SHALL show warning W9

6.7 WHEN admin removes a teacher from an offering and confirms, THE system SHALL end the assignment with its end date and keep the record

6.8 WHEN an assignment ends, THE system SHALL refuse the teacher's access to that offering from the next request

6.9 WHEN admin assigns a removed teacher to the same offering again, THE system SHALL create a new assignment and keep the old one in the history

6.10 WHEN a teacher's account is deactivated, THE system SHALL keep the teacher's assignments open and show "غير نشط" beside the name to admin

6.11 WHILE all teachers of an offering are deactivated, THE system SHALL show admin the note "لا يوجد معلم نشط" on it

6.12 WHEN a deactivated teacher is reactivated, THE system SHALL give access again to the offerings whose assignments are still open

6.13 WHEN this start date is in the future, or is before today and before the start of the academic year of the offering, THE system SHALL reject the request with error message "تاريخ البداية غير صحيح"

### Requirement 7: Adding Students to a Class

**User Story:** As an admin, I need to add students to a class and its subjects in one step so that enrollment is fast and complete.

#### Acceptance Criteria

7.1 WHEN admin adds a student to a class, THE system SHALL create a main membership with its start date and enroll the student in the class subjects that admin selected; it SHALL fill in today as the start date, and allow admin to choose an earlier date

7.2 THE system SHALL select by default all subjects of the class whose semester has not ended

7.3 WHEN admin selects a subject whose semester has ended, THE system SHALL show warning W4

7.4 THE system SHALL allow admin to add a student directly to a class of any study year, without earlier study years in the site

7.5 THE system SHALL NOT ask for old grades of study years from before the site, and SHALL NOT show those study years as unfinished

7.6 WHEN the student has an open main membership in another class, THE system SHALL show warning W10 and offer to record the year result first

7.7 WHEN admin confirms W10, THE system SHALL end the other main membership as a transfer (Requirement 13) in the same change, so that the student has only one open main membership

7.8 WHEN the student already has an open main membership in the same class, THE system SHALL reject the request with error message "الطالب موجود في هذا الصف بالفعل"

7.9 WHEN the selected account is not a student, THE system SHALL reject the request with error message "الحساب المختار ليس حساب طالب"

7.10 WHEN the selected student is deactivated, THE system SHALL show warning W9

7.11 THE system SHALL allow admin to select several students and add them to a class in one action

7.12 WHEN some of the selected students are refused for data protection, THE system SHALL add the others and show each refused student with the error message

7.13 WHEN a student who left a class is added to it again, THE system SHALL create a new membership and keep the old one in the history

7.14 WHEN a student with a subject-only membership in a class gets a main membership in the same class, THE system SHALL keep the existing enrollments

7.15 WHEN a student's account is deactivated, THE system SHALL keep the student's memberships and enrollments unchanged and show "غير نشط" beside the name to admin

7.16 WHEN this start date is in the future, or is before today and before the start of the academic year of the class, THE system SHALL reject the request with error message "تاريخ البداية غير صحيح"

7.17 WHEN admin confirms W10, THE system SHALL use this start date as the transfer date, and refuse a student whose other main membership started after it with error message "تاريخ النقل غير صحيح"

7.18 WHEN a main membership gets days on which the student is also in another main class, by adding, transfer, undo, withdrawing a result or placement, THE system SHALL show warning W55 with the other class and these days. The day of leaving one class and joining the other is not such a day, and a membership marked "أُضيف بالخطأ" and a subject-only membership do not count

### Requirement 8: Single Subjects

**User Story:** As an admin, I need to give a student any single subject so that the student can repeat a subject or take a subject of another year.

#### Acceptance Criteria

8.1 THE system SHALL allow admin to enroll any student in any offering, whatever the study year of its classes or of the student

8.2 WHEN admin enrolls a student in a single subject, THE system SHALL require one of the classes served by that offering as the class the student attends with, and reject a request without it with error message "اختر الصف الذي يدرس معه الطالب"

8.3 WHEN the student has no open membership in that class, THE system SHALL create a subject-only membership in it

8.4 THE system SHALL allow a student to have subject-only memberships in several classes at the same time, with or without a main membership

8.5 WHEN the student already has an active or completed enrollment in the same offering, THE system SHALL reject the request with error message "الطالب مسجل في هذا المقرر بالفعل"

8.6 WHEN the student already has an active or completed enrollment in the same subject and semester through another offering, THE system SHALL show warning W8

8.7 WHEN the subject is a repeat, THE system SHALL show admin "درس الطالب هذه المادة من قبل" with the earlier class and academic year before saving

8.8 WHEN the semester has ended, THE system SHALL show warning W4

8.9 WHEN the student is deactivated, THE system SHALL show warning W9

8.10 WHEN admin ends the last active enrollment of a subject-only membership that has no completed enrollment, THE system SHALL end the membership with the same date and reason, also when it has a year result

8.11 WHEN a subject-only membership has no active enrollment and at least one completed enrollment, THE system SHALL let admin record its result by hand, and show the note "ناجح فقط إذا نجح الطالب في كل المواد التي أخذها مع هذا الصف". An automatic change (spec 8) SHALL record, change or withdraw this result also while the membership has active enrollments, but only when every enrollment that did not end early has a final grade, or to withdraw a result whose grades are no longer all final

### Requirement 9: Limit of 3 Subjects per Semester

**User Story:** As an admin, I need a warning above 3 subjects so that no student gets more subjects than time slots by mistake.

#### Acceptance Criteria

9.1 THE system SHALL count for each student the active and completed enrollments in one semester of one academic year, over all classes and including repeats, and not count enrollments that ended early

9.2 WHEN an admin action would raise this count above 3, THE system SHALL show warning W1 with the real new count and the student's subjects of that semester

9.3 THE system SHALL apply 9.2 in every action that creates, reopens or moves an enrollment

9.4 WHEN several requests for the same student arrive at the same time, THE system SHALL save an enrollment above 3 only with a confirmation given for the real count at the moment of saving

9.5 WHEN admin replaces a subject with another one for a student in one action, THE system SHALL save both changes or neither of them

### Requirement 10: Counted Study Year, Repeats and Left-out Subjects

**User Story:** As an admin, I need each enrollment to record its study year so that repeated and postponed subjects count toward the right year.

#### Acceptance Criteria

10.1 THE system SHALL record exactly one counted study year (1 to 4) for every enrollment

10.2 WHEN the enrollment is a repeat, THE system SHALL use the counted study year of the first completed enrollment in that subject

10.3 WHEN 10.2 does not apply and the subject is on the student's list of left-out subjects, THE system SHALL use the study year of the class where it was left out

10.4 WHEN the enrollment comes from a main membership and neither 10.2 nor 10.3 applies, THE system SHALL use the study year of the class

10.5 WHEN the enrollment is a single subject and neither 10.2 nor 10.3 applies, THE system SHALL require admin to choose the counted study year, without a preselected value, and reject a request without it with error message "اختر السنة التي تُحتسب فيها المادة"

10.6 THE system SHALL allow admin to change the counted study year of any enrollment, and show warning W18 when it differs from 10.2 to 10.4

10.7 THE system SHALL link every repeat to the earlier enrollments of the student in that subject and keep them unchanged

10.8 THE system SHALL treat a subject of the student's main class as left out while the student has no active or completed enrollment in that subject

10.9 THE system SHALL NOT treat a subject as left out when it was removed from the class, or when the student's membership in that class ended early, or when it was added to the class after the membership had ended or got a year result

10.10 THE system SHALL list the left-out subjects of each student once per subject, with the study year and class where they were left out

10.11 WHILE a study year has a left-out subject of the student, THE system SHALL show that study year to admin as "غير مكتملة"

### Requirement 11: Leaving and Removal

**User Story:** As an admin, I need to end a student's membership or enrollment without deleting anything so that the history stays complete.

#### Acceptance Criteria

11.1 THE system SHALL offer admin two actions for a membership and for a single enrollment: "تسجيل مغادرة" (left) and "إزالة" (removed)

11.2 THE system SHALL require a written reason for both actions, and reject an empty one with error message "السبب مطلوب"

11.3 THE system SHALL fill in today as the end date, and allow admin to choose an earlier date

11.4 WHEN the end date is in the future or before the start date of the membership or enrollment, THE system SHALL reject the request with error message "تاريخ النهاية غير صحيح"

11.5 WHEN admin ends a membership, THE system SHALL end all its active enrollments, including those of a semester that has not started, with the same date and reason

11.6 WHEN admin ends a membership, THE system SHALL keep the enrollments whose semester ended on or before the chosen end date as completed, also when admin records the leaving later

11.7 WHEN admin ends a membership and the student has active enrollments through other classes, THE system SHALL keep them and list them in the confirmation dialog

11.8 WHEN admin ends a single enrollment of a main membership, THE system SHALL keep the membership and its other enrollments

11.9 THE system SHALL never delete a membership or an enrollment, and SHALL refuse deletion in the database

11.10 THE system SHALL show admin the exact action (مغادرة, إزالة, نقل or أُضيف بالخطأ), the written reason, the end date, and who recorded it

11.11 THE system SHALL never send the action, the written reason or the person who recorded it to a student or teacher, including in API responses

11.12 THE system SHALL end a membership or enrollment only through a Server Action submitted from a confirmation dialog; opening a page SHALL never change data

### Requirement 12: Correcting Mistakes

**User Story:** As an admin, I need to undo wrong actions and mark a student who was added by mistake so that a mistake does not harm the student.

#### Acceptance Criteria

12.1 WHEN admin chooses "تراجع" on a membership that ended early and confirms, THE system SHALL open the same membership again, together with its enrollments that ended or moved to another class in the same action; WHEN the undone action was a transfer, THE system SHALL also end the enrollments that this transfer started in the other class, also completed ones

12.2 WHEN admin chooses "تراجع" on a single enrollment that ended early in a membership that has not ended early, THE system SHALL open that enrollment again

12.3 WHEN an undo breaks a rule, THE system SHALL show the matching warning: W1, W8, W9, W10 or W11

12.4 WHEN an undo would create an exact duplicate (7.8 or 8.5), THE system SHALL reject the whole undo with the error message of that rule

12.5 WHEN a class subject was removed from the class after admin recorded the end of the enrollment, THE system SHALL leave that enrollment ended and tell admin "لم تعد هذه المادة ضمن مواد الصف: [subject]"

12.6 THE system SHALL keep the original action and the undo in the audit log

12.7 THE system SHALL offer admin the action "أُضيف بالخطأ" with a confirmation dialog for every membership, open or ended; WHEN admin undoes it, THE system SHALL give back the status from before the mark

12.8 WHEN admin confirms "أُضيف بالخطأ", THE system SHALL end the membership and all its enrollments early, without asking for a written reason

12.9 WHEN the student has attendance, an exam or a grade in that class, THE system SHALL show warning W16

12.10 WHEN a membership is marked "أُضيف بالخطأ", THE system SHALL NOT show the student that membership, its subjects or its books, including in API responses

12.11 WHEN a membership is marked "أُضيف بالخطأ", THE system SHALL keep showing it to admin with this mark, its dates and who recorded it

12.12 THE system SHALL ignore memberships marked "أُضيف بالخطأ" when it finds repeats, left-out subjects, the latest class and the year result of a student

### Requirement 13: Transfer to Another Class

**User Story:** As an admin, I need to move a student to another class during the year so that the student continues without losing history.

#### Acceptance Criteria

13.1 WHEN admin transfers a student with an open main membership to another class, THE system SHALL end the old membership with the action نقل and open a main membership in the new class, with the same transfer date; it SHALL fill in today, and allow admin to choose an earlier date

13.2 WHEN the new class is in another academic year, THE system SHALL show warning W12

13.3 WHEN both classes share an offering, THE system SHALL keep the student's enrollment in it without a break and connect it to the new class from the transfer date

13.4 WHEN both classes have the same subject in the same semester through different offerings, THE system SHALL end the old active enrollment, enroll the student in the offering of the new class, and link the two enrollments

13.5 WHEN the old class has an active subject that the new class does not have, THE system SHALL end that enrollment

13.6 WHEN the new class has a subject that the old class does not have, THE system SHALL select it by default if its semester has not ended

13.7 THE system SHALL keep the enrollments of the old class whose semester ended on or before the transfer date as completed

13.8 THE system SHALL show admin both classes with their study years, and what happens to each subject (stays, moves, continues in the new class, ends, new), each subject once, before admin confirms. A subject of 13.4 continues, and the page says that the grades of the midterm, the final and the activities go along (spec 8, 8.1), and that the attendance and the grades of additional exams stay with the old class

13.9 WHEN the transfer breaks another rule, THE system SHALL show the matching warning: W1, W4, W8, W9 or W11

13.10 THE system SHALL save the whole transfer or nothing

13.11 WHEN the transfer date is in the future, is before the start of the old membership, or is before today and before the start of the academic year of the new class, THE system SHALL reject the request with error message "تاريخ النقل غير صحيح"

### Requirement 14: Year Result

**User Story:** As an admin, I need to record the result of the year for each student so that the class gets the right label and the student can continue.

#### Acceptance Criteria

14.1 THE system SHALL let admin record one of two results for a main membership: "ناجح: ينتقل إلى السنة التالية" or "لم ينجح: يبقى في السنة نفسها"

14.2 THE system SHALL NOT ask for or store any grade, percentage, or pass or fail result per subject in this step

14.3 WHEN admin records that the student moves up, THE system SHALL give the class the label ناجح, also when the student has a failed subject

14.4 WHEN admin records that the student stays, THE system SHALL give the class the label لم ينجح

14.5 WHEN a year result is recorded for an open membership, THE system SHALL close the membership with the result date and treat its active enrollments as completed

14.6 WHEN semester 2 has not ended, THE system SHALL show warning W13

14.7 WHEN the membership ended by leaving, removal or transfer, THE system SHALL show warning W14

14.8 WHEN admin confirms W14, THE system SHALL change the label to the result and keep the end date, the reason and the ended enrollments

14.9 THE system SHALL allow admin to select several students of a class and record the same result for them in one action

14.10 WHEN the student has left-out subjects, THE system SHALL show them to admin before the result is saved

14.11 THE system SHALL allow admin to change a recorded result at any time, also for a subject-only membership

14.12 WHEN admin withdraws a recorded result ("إلغاء النتيجة") and confirms, THE system SHALL return the membership to its status before the result

14.13 WHEN admin changes a result and the student has a later main membership, THE system SHALL show warning W17 and SHALL NOT change the later membership. This does not apply to an automatic change of the result of a subject-only membership: no class depends on that result

14.14 WHEN admin withdraws a result and the student has an open main membership in another class, THE system SHALL show warning W10 and, after the confirmation, end that membership as in 7.7

### Requirement 15: Moving to the New Year

**User Story:** As an admin, I need to place students in their class of the new academic year so that every student continues in the right year with the right subjects.

#### Acceptance Criteria

15.1 THE system SHALL show admin a list "قائمة الانتظار" of students whose latest main membership has a year result, except students with the result ناجح in study year 4

15.2 THE system SHALL show for each student on the list the old class, the result, the left-out subjects and every reason for waiting that applies:

| Reason | Text |
|--------|------|
| No passed year 3 recitation, for a student with ناجح in study year 2 | بانتظار اجتياز تسميع السنة الثالثة |
| ناجح, but the old class has no next class | لم يُحدَّد الصف التالي |
| The account is deactivated | الحساب غير نشط |
| None of the above | بانتظار اختيار الصف |

For a student whose automatic placement was stopped, THE system SHALL also show the text of every warning that stopped it (spec 8, 10.3), except W11 beside the reason of the recitation and W9 beside the reason of the account, because they say the same.

15.3 THE system SHALL let admin set for each class its next class ("الصف التالي"), chosen from the classes of the next study year in a later academic year

15.4 WHEN admin places a student with the result ناجح, THE system SHALL show the classes of the next study year in a later academic year first, with the next class of the old class already selected

15.5 WHEN admin places a student with the result لم ينجح, THE system SHALL show the classes of the same study year in a later academic year first, with none already selected

15.6 WHEN admin chooses a class that does not follow 15.4 or 15.5, THE system SHALL show warning W15

15.7 WHEN admin places a student, THE system SHALL show the subjects of the new class by semester and the subjects the student took before, and let admin choose which new subjects to keep and which subjects to repeat

15.8 WHEN the placement breaks another rule, THE system SHALL show the matching warning: W1, W4, W8, W9 or W11

15.9 WHEN admin places a student, THE system SHALL save the main membership, the chosen subjects and the repeats together or not at all

15.10 WHEN a student stays in the same study year, THE system SHALL let admin choose to repeat all subjects or only some of them

15.11 WHEN a student who stays does not repeat a subject that was completed before, THE system SHALL keep the old enrollment as the one that counts and SHALL NOT treat the subject as left out

15.12 THE system SHALL allow admin to place several students in one action when each of them takes all subjects of the selected class and no repeat

15.13 WHEN no class of 15.4 or 15.5 exists yet, THE system SHALL show the message "لا يوجد صف مناسب في العام الجديد"

15.14 THE system SHALL let admin show or hide deactivated students on the list, and hide them by default

15.15 WHEN admin places a student with the result لم ينجح, THE system SHALL mark each earlier subject whose counting final grade is below the pass mark with "لم ينجح" and start it as repeated: with the new class if it has the subject, else with another class of the same academic year, but never in a semester that has ended. Every other earlier subject SHALL start as "لا يعيدها". Admin SHALL be able to change each choice before saving (owner, 2026-12-28)

### Requirement 16: Year 3 Recitation

**User Story:** As an admin or teacher, I need to record the recitation of 2 juz' in one session so that the academy knows who can move to year 3.

#### Acceptance Criteria

16.1 THE system SHALL provide a form "تسميع السنة الثالثة: جزءان (40 صفحة) في جلسة واحدة" with the result (اجتاز or لم يجتز) and the date, with today filled in

16.2 WHEN the result is not chosen, THE system SHALL reject the request with error message "اختر نتيجة التسميع"

16.3 WHEN the date is in the future, THE system SHALL reject the request with error message "تاريخ التسميع غير صحيح"

16.4 THE system SHALL allow admin to record a result for any student, including a recitation from before the site started

16.5 THE system SHALL allow a teacher to record a result only for a student with an enrollment that did not end early in an offering where the teacher has an open assignment

16.6 WHEN a teacher sends a result for any other student or for an ID that does not exist, THE system SHALL save nothing and return the same error message as 20.2

16.7 THE system SHALL save each new session as a separate entry with the result, the date, who entered it and when

16.8 WHEN a student has several entries, THE system SHALL use the one with the latest session date, and for the same date the one entered last

16.9 WHEN the student's result is already اجتاز, THE system SHALL refuse a new entry from a teacher with error message "سُجّل اجتياز الطالب من قبل. التعديل للإدارة فقط"

16.10 THE system SHALL allow only admin to change the result or date of an entry, or to cancel an entry made by mistake

16.11 WHEN admin changes or cancels an entry, THE system SHALL keep the old values, who changed them and when, visible to admin

16.12 WHEN a student without the result اجتاز gets a main membership in a class of study year 3 and never had one in study year 3 or 4, THE system SHALL show warning W11

16.13 THE system SHALL apply 16.12 in every action that creates or reopens a main membership: adding, transfer, placement and undo

16.14 THE system SHALL NOT check the year 3 recitation for single subjects or for a class of study year 4

16.15 WHEN the result changes from اجتاز to another state, THE system SHALL NOT end or change any membership of the student

16.16 THE system SHALL NOT use the semester recitations (تسميع الحزب) in any check of this spec

### Requirement 17: Class Labels

**User Story:** As a student, I need a clear label on each class so that I know my status in it.

#### Acceptance Criteria

17.1 THE system SHALL show exactly one label for each class on a student's page:

| Situation | Label |
|-----------|-------|
| The membership is open and has no result | حالي |
| Result: moves up, or all single subjects passed | ناجح |
| Left, removed or transferred, without a result | غادر الصف |
| Result: stays, or a single subject not passed | لم ينجح |

17.2 WHEN a student had several memberships in the same class, THE system SHALL show the student the class once with the label of an open membership, or else of the latest one, and show admin all of them with their dates

17.3 WHEN a student repeats a year or a subject with another class, THE system SHALL show both the old and the new class, each with its own label

17.4 THE system SHALL show a class with a subject-only membership together with the names of the subjects the student takes there

17.5 THE system SHALL show every label as text, not only as a color

### Requirement 18: Admin Pages

**User Story:** As an admin, I need clear pages for the academic structure so that I can manage it from my phone.

#### Acceptance Criteria

18.1 THE system SHALL provide admin pages for academic years, subjects, classes, one class, one offering, one student's academic record, and students waiting for a new class, with links from the admin dashboard, and with the number of the waiting students of 15.1 there (also 0, without deactivated students)

18.2 THE classes page SHALL show the current academic year by default, or the next one when no year is current, and let admin filter by academic year and study year

18.3 THE class page SHALL show the subjects of each semester with their offerings and teachers, and the students with label, membership type and number of subjects

18.4 THE offering page SHALL show its subject, semester, classes, open and ended teacher assignments, and students with their class. Students whose enrollment ended come after the others (spec 8, 13.4)

18.5 THE student's academic record SHALL show all memberships and enrollments with dates, labels, reasons, counted study years, repeats, left-out subjects and the entries of the year 3 recitation

18.6 THE student's academic record SHALL be linked from the student's account in the accounts page

18.7 THE system SHALL show lists of students, classes and offerings in pages of 20, with search by name for students

18.8 THE system SHALL let admin search students by full name or phone number when adding them, and show the masked ID number (****1234) to tell equal names apart

18.9 THE system SHALL show all pages of this spec, for every role, at a width of 360px without horizontal scrolling, with touch targets of at least 44×44px

18.10 WHEN a list is empty, THE system SHALL show a short Arabic text that says so, for example "لا يوجد طلاب في هذا الصف"; WHEN nothing exists yet, not after a search or filter, it SHALL also say what fills the list, with a link for admin to that step and without a link for a teacher or student. This holds for every list of the site. WHILE the site has no academic year, no subject, no class, no teacher or no student, the admin dashboard SHALL show the first of these that is missing as the next step, with a link

18.11 WHEN admin opens a class, offering or student record that does not exist, THE system SHALL show the message "الصفحة غير موجودة"

18.12 THE class page SHALL show the actions of each student's membership (transfer, year result, undo, leaving, removal, "أُضيف بالخطأ") in one menu "إجراءات" on every width, usable with the keyboard and a screen reader. Leaving, removal and "أُضيف بالخطأ" SHALL stand apart in the color of danger, and every action SHALL ask as in 11.12. The academic record of one student SHALL keep its buttons

### Requirement 19: Teacher and Student Pages

**User Story:** As a teacher or student, I need to see only what belongs to me so that I find my work quickly and other people's data stays private.

#### Acceptance Criteria

19.1 THE system SHALL show a teacher on the page "مقرراتي" only the offerings with an open assignment of that teacher, with subject, semester, academic year, classes and number of students

19.2 WHEN a teacher has no open assignment, THE system SHALL show the message "لا توجد مقررات مسندة إليك حاليًا"

19.3 WHEN a teacher opens an assigned offering, THE system SHALL show the full name and class of its students whose enrollment did not end early, in pages of 20 with search by name and a filter by class

19.4 WHEN a teacher opens the year 3 recitation of a student allowed by 16.5, THE system SHALL show the result in use and its date

19.5 THE system SHALL NOT show a teacher the phone number, any part of the ID number, other subjects, past classes, left-out subjects or older recitation entries of a student

19.6 THE system SHALL show a student on the page "صفوفي" every class the student was ever in, except those marked "أُضيف بالخطأ", newest academic year first, with class name, study year, academic year and label

19.7 WHEN a student opens one of their classes, THE system SHALL show the subjects the student took or takes there

19.8 THE system SHALL show a student on the page "موادي الحالية" their active enrollments, grouped by semester with its dates, with subject and class

19.9 WHEN an enrollment is a repeat, THE system SHALL show the student the word "إعادة" and the counted study year beside the subject

19.10 WHEN the student has left-out subjects, THE system SHALL show them to the student under the title "مواد مؤجلة"

19.11 WHEN the student has an entry of the year 3 recitation, THE system SHALL show the student the result in use and its date, without who entered it

19.12 WHEN a student has no active enrollment, THE system SHALL show the message "لا توجد مواد حالية"

19.13 WHEN a student has no class to show, THE system SHALL show the message "لم تُسجَّل في أي صف بعد"

19.14 THE system SHALL NOT show a student the names or number of other students

### Requirement 20: Permissions and Safe Changes

**User Story:** As the system, I need to check every request on the server so that nobody sees or changes data without permission.

#### Acceptance Criteria

20.1 THE system SHALL allow only admin to run any action that creates or changes data in this spec, except a new year 3 recitation entry by a teacher (16.5)

20.2 WHEN a teacher or student calls any other action, THE system SHALL change nothing and return error message "ليس لديك صلاحية لتنفيذ هذا الإجراء"

20.3 WHEN a visitor without a valid session opens a page or calls an action of this spec, THE system SHALL redirect to /login and return no data

20.4 WHEN a teacher or student opens an admin page of this spec, THE system SHALL show the message "ليس لديك صلاحية للوصول إلى هذه الصفحة"

20.5 WHEN a teacher requests an offering without an open assignment to it, THE system SHALL refuse with the message of 20.4

20.6 WHEN a student requests a class in which the student never had a membership, or only one marked "أُضيف بالخطأ", THE system SHALL refuse with the message of 20.4

20.7 WHEN a teacher or student requests an ID that does not exist, THE system SHALL answer exactly as in 20.5 and 20.6, so that nobody can find valid IDs by guessing

20.8 THE system SHALL take the identity of the teacher or student from the session, never from the URL or the form

20.9 WHEN the same request is submitted twice, THE system SHALL make the change only once

20.10 WHEN the data changed after the page was opened, so that the action is no longer possible, THE system SHALL change nothing and show the message "تغيّرت البيانات. حدّث الصفحة وحاول مرة أخرى"

20.11 THE system SHALL refuse a second open main membership, a second enrollment in the same offering and a duplicate assignment also when the requests arrive at the same time

20.12 WHEN the sessions of a user end while a change of this user waits to be saved, for example because another admin changed the phone or ID number of a login that someone else uses, THE system SHALL change nothing and show the message "انتهت صلاحية الجلسة. سجّل الدخول مرة أخرى". A newer login of the same user does not stop the change

20.13 WHEN another admin changed the dates of an academic year, the name of a subject, the name, study year, academic year or next class of a class, a year result, or an entry of the year 3 recitation, after the page was opened, and saving would bring the old value back, THE system SHALL change nothing and show the message of 20.10

### Requirement 21: Audit and Data for Later Specs

**User Story:** As the project team, we need complete history and clear connection points so that later specs use this data without changing its rules.

#### Acceptance Criteria

21.1 WHEN a change of this spec is saved, THE system SHALL record an audit log entry in the same transaction as the change, with one of these actions:

| Area | Actions |
|------|---------|
| Academic years | `academic_year_created`, `academic_year_updated`, `academic_year_deleted` |
| Subjects | `subject_created`, `subject_updated`, `subject_deleted` |
| Classes | `class_created`, `class_updated`, `class_deleted`, `class_subject_added`, `class_subject_removed` |
| Teachers | `teacher_assigned`, `teacher_unassigned` |
| Class memberships | `class_student_added`, `class_student_left`, `class_student_removed`, `class_student_added_by_mistake`, `class_student_restored`, `class_student_transferred` |
| Enrollments | `enrollment_created`, `enrollment_ended`, `enrollment_restored`, `enrollment_study_year_changed` |
| Results | `year_result_recorded`, `year_result_changed`, `year_result_withdrawn` |
| Year 3 recitation | `year3_recitation_recorded`, `year3_recitation_changed`, `year3_recitation_cancelled` |

21.2 THE system SHALL include in each entry the affected student or teacher, the class or offering, the old and new values, and the reason, date and confirmed warnings (1.9) if there are any

21.3 WHEN one action changes several students, THE system SHALL record a separate entry for each student; WHEN a class moves to another academic year (4.10), no data of a student changes, so THE system SHALL record one entry for the class with the students and their warnings

21.4 WHEN the audit entry cannot be saved, THE system SHALL save no part of the change

21.5 THE system SHALL NOT write phone numbers or any part of ID numbers in these entries. In every text that a person writes, such as a reason or the name of a class or subject, every number of 7 or more digits, every phone number written with spaces or dashes, and every number of 9 or more digits written in groups of 3 or more digits (an ID number such as 123 456 789), every phone number with + or 00 and the country code, also with dots, slashes or brackets, and every passport number (6 to 20 Latin letters and digits, with 5 or more digits, also when its letters stand apart, such as AB 123456) SHALL be hidden in the audit entry

21.6 WHEN a change is automatic, THE system SHALL mark its audit entry as automatic

21.7 THE system SHALL be able to answer for any student and class or offering which status of this table applies, so that later specs use these rules:

| Status | Books of the class | Own old grades and attendance | New lectures and official exams |
|--------|--------------------|-------------------------------|---------------------------------|
| Current | Yes | Yes | Yes |
| Passed or failed | Yes | Yes | The class is finished |
| Ended by leaving, removal or transfer, also with a later result (14.8) | Yes | Yes | No, nothing added after the end date |
| Marked "أُضيف بالخطأ", or never a member | No | No | No |

21.8 THE system SHALL keep a subject connected to a past class of the student also when it was later removed from that class, so that spec 3 can show its book

21.9 THE system SHALL keep for each enrollment the offering, the class, the counted study year, the start and end dates and the links to repeated and transferred enrollments, so that specs 5 to 9 can connect attendance, exams, grades and class messages to it

21.10 THE system SHALL have one single operation that records, changes or withdraws a year result and one that places a student, both used by the admin pages and later by spec 8, with the same checks and audit entries. Only 8.11 and 14.13 differ for an automatic change

21.11 WHEN one of these operations runs as an automatic change and 1.11 stops it, THE system SHALL return the reasons and leave the student without a new class

21.12 THE system SHALL have one single check for "attendance, an exam or a grade in this class" (12.9), which finds the data of specs 5, 7 and 8

21.13 WHEN a change is automatic, THE system SHALL use today as its date

**Where later specs connect**

This text is for the design. It adds no work to this spec.

1. The automatic move of spec 8 starts when the last subject grade of a student's main class is released.
2. If no subject is failed, spec 8 calls the operations of 21.10: result ناجح, then placement in the next class with all its subjects. No admin action is needed.
3. If the placement is stopped, for example by a missing next class, no passed year 3 recitation, a deactivated account or more than 3 subjects, the result ناجح stays and the student waits on the list of 15.1. Spec 8 adds the reasons that are not in 15.2, and tries the placement again when a reason is solved, for example after the recitation is passed.
4. If a subject is failed, spec 8 changes nothing by itself. It shows admin the failed subjects, and admin records the result (14.1) and does the placement (15.7).
5. A left-out subject is not a failed subject, so it does not stop the automatic move. Its study year stays unfinished.
6. Spec 8 also sets the result of subject-only memberships (8.11) from the released grades.
7. After a transfer, the grades of the same subject move with the student to the linked enrollment of 13.4, and admin can correct them.
8. The overall grade counts only years studied in the site (7.5).

### Requirement 22: Deleting What Was Created by Mistake

**User Story:** As admin, I want to delete a class, a subject or an academic year that I created by mistake, so that the lists show only what is real.

History is never deleted. So only something that is completely empty can be deleted: nothing in the database belongs to it.

#### Acceptance Criteria

22.1 WHEN a class is empty, THE system SHALL let admin delete it. A class is empty when it has no subject and no student, also none that was removed, ended or marked as a mistake, no semester recitation, and is the next class of no other class

22.2 WHEN a subject is empty, THE system SHALL let admin delete it, also when it is stopped. A subject is empty when it has no offering, no edition or upload of a book, no question, no import or preview of an import, and no practice exam

22.3 WHEN an academic year is empty, THE system SHALL let admin delete it. A year is empty when it has no class, no offering, no semester recitation, and no edition of a book starts with it

22.4 THE system SHALL show the button for deleting only while the thing is empty

22.5 WHEN admin presses this button, THE system SHALL ask in a dialog that names the thing, and SHALL say that this cannot be undone

22.6 THE system SHALL check again in the transaction of the deletion that the thing is empty. WHEN something was added to it in the meantime, also by a request at the same moment, THE system SHALL delete nothing and refuse with the message of 20.10

22.7 WHEN the name, dates or another shown value changed since the page was opened, THE system SHALL delete nothing (20.13)

22.8 THE database SHALL refuse to delete a class, subject or academic year while any row of any table points to it, whoever asks. It SHALL still refuse to empty these tables, and to delete from every other table with history

22.9 THE audit entry of the deletion SHALL have the name, and for a class also its study year and the name of its academic year, because nothing else tells later what it was

22.10 WHEN a class or an academic year was deleted, THE system SHALL show the list that it was in

A class that ever got a subject is not empty: its offering has a midterm and a final from the beginning, and both stay. Admin can rename such a class, or use it for the right year (4.7).
