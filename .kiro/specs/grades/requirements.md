# Requirements Document

**Status:** approved, 2026-12-27. The former open points are decided, see "Decisions" at the end.

## Introduction

This specification covers the grades of الأكاديمية العلمية للعلوم الشرعية: the percentages of an offering, activities grades, the subject grade and its release, corrections, the semester, year and overall grades, the automatic year result and move, and the semester recitation (تسميع الحزب).

It builds on `foundation-auth` (sessions, permission checks, audit log), `academic-structure` (enrollments, repeats, year result, placement, warnings) and `lectures-attendance` (form of the recording page).

**References:** "FA 14.16", "AS 1.1" and "LA 7.9" are criteria of `foundation-auth`, `academic-structure` and `lectures-attendance`. W1 to W45 are the warnings of earlier specs, and W55 is one of `academic-structure`. A number without letters is in this document.

**Owned by other specs**

| Spec | Owns | What this spec needs from it |
|------|------|------------------------------|
| 6 `question-bank-exams` | Creating, correcting and cancelling exams, their type, name, points and dates, makeup exams, and the one moment when the results of an exam are released | The exams of an offering, their first percentage and this moment. Its actions apply 2.5, 2.10 and 7.4 |
| 7 `exam-taking` | Attempts and their points | One result for each student and exam: points and highest possible points, or "no submission". Only the attempt that counts, and a new result after a correction |
| 9 `results-publishing` | Full-marks message and answers PDF | Nothing. It reads the exam grade in use (3.1) as a share of the full exam, and prepares its texts again when that grade changes |
| 10 `practice-exams` | Practice exams | Nothing. They never reach this spec |
| 2 `academic-structure` | Year result, placement, year 3 recitation, counted study year | The operations of AS 21.10 and the links of AS 21.9 |

**Not in this spec:** printed certificates, exported grade lists, letter grades, ranking of students, and grades from before the site (AS 7.5).

## Glossary

| Term | Arabic in the UI | Definition |
|------|------------------|------------|
| Part | جزء من العلامة | The activities, or an official exam, with a percentage above 0. Demo exams are never parts |
| Percentage | النسبة | The share of a part in the subject grade |
| Grade in use | - | The grade of a part that counts for a student (3.1) |
| Admin grade | علامة من الإدارة | A grade of a part that admin entered in place of the exam result |
| Subject grade | علامة المادة | The sum of the parts of one enrollment |
| Partial grade | علامة جزئية | A subject, semester or year grade that is not complete yet |
| Release | إصدار العلامات | The admin action that shows the complete subject grade to the student. It is not the release of exam results |
| Final grade | علامة نهائية | A released subject grade |
| Pass mark | علامة النجاح | The lowest subject grade that passes, 60 by default |
| Counted semester | - | The semester of the program in which a subject counts (9.2) |
| Semester recitation | تسميع الحزب | A pass or fail result once per semester. It is separate from the year 3 recitation of AS Requirement 16 |

## Requirements

### Requirement 1: Warnings for Grades

**User Story:** As an admin, I need a warning before a grade action has an unusual effect, and the choice to continue, so that I am informed but never blocked.

#### Acceptance Criteria

1.1 WHEN an admin action meets a situation of the table in 1.2, THE system SHALL show the warning with the dialog and rules of AS 1.1, AS 1.3 to AS 1.10 and AS 1.12

1.2 THE system SHALL use these warnings and texts:

| Code | Situation | Text |
|------|-----------|------|
| W46 | Grades are released while the percentages do not total 100% | مجموع النسب [total]% وليس 100%. ستكون العلامة النهائية من [total]. |
| W47 | Grades are released while some students have a part without a grade | بعض الطلاب لم تكتمل علاماتهم، ولن تصدر علاماتهم النهائية الآن. عدد الطلاب: [count]. |
| W48 | Grades are released before the results of a published exam that is a part | لم تصدر نتائج هذا الامتحان بعد: [exam]. |
| W49 | A change affects grades that students already see | ستتغير علامات يراها الطلاب. عدد الطلاب: [count]. |
| W50 | A change moves final grades across the pass mark | ستتغير النتيجة في المادة بين «ناجح» و«لم ينجح». عدد الطلاب: [count]. |
| W51 | A change makes final grades partial | ستتحول علامات نهائية صادرة إلى علامات جزئية. عدد الطلاب: [count]. |
| W52 | A change affects a final grade of a student whose main class already has a year result | سُجّلت نتيجة السنة: [label]. لن تتغير مع هذا التغيير. |
| W53 | Admin records a year result while a subject of that year has no final grade | لم تصدر كل علامات الطالب في هذه السنة: [subjects]. |
| W54 | Admin records لم ينجح for a student without a failed subject, or a result of single subjects that differs from their grades | هذه النتيجة لا توافق علامات الطالب الصادرة. |
| W56 | Grades are released while an exam that is a part is still a draft, for example because it was on paper (3.5) | هذا الامتحان مسودة ولم يُنشر في الموقع: [exam]. إذا كان ورقيًا فتابع، وستُحتسب علاماته المحفوظة. اترك المسودة كما هي، لأن إلغاءها يُخرج نسبة الامتحان من العلامة. |

1.3 WHEN the changed grades belong to several students, THE system SHALL show admin the old and new subject grade of each of them in the same dialog

### Requirement 2: Percentages

**User Story:** As an admin, I need to set how much each exam and the activities count so that every subject is graded as planned.

#### Acceptance Criteria

2.1 WHEN an offering is created, THE system SHALL give the activities 20%, beside the midterm with 40% and the final with 40% (spec 6)

2.2 THE system SHALL allow only admin to change percentages, on one page per offering that shows all official exams, the activities and "المجموع: [total]%", updated while admin types

2.3 WHEN a percentage is not a number from 0 to 100 with at most 2 decimal places, THE system SHALL reject the request with error message "النسبة يجب أن تكون رقمًا بين 0 و100، بمنزلتين عشريتين على الأكثر"

2.4 WHEN the total is not 100, THE system SHALL save the percentages and show admin on the offering "مجموع النسب [total]% وليس 100%" until it is 100

2.5 WHEN admin adds an exam with a percentage (spec 6), THE system SHALL apply 2.4, 2.7 and 2.8 and SHALL NOT change the other percentages by itself

2.6 WHEN the percentage of an official exam or the activities is 0, THE system SHALL leave this part out of the grade, keep its results and entered grades, and show "لا يُحتسب في العلامة"

2.7 WHEN a percentage changes, THE system SHALL recalculate all grades of the offering at once, and scale entered activities grades to the new percentage (5.2)

2.8 WHEN students already see a grade of the offering, THE system SHALL show warnings W49 to W52 where they apply, and save only after the confirmation; otherwise it SHALL save without a dialog

2.9 THE system SHALL use the same percentages for all classes and students of the offering

2.10 WHEN admin cancels or restores an exam with a percentage (spec 6), THE system SHALL take the exam and its percentage out of the grade and the total, or put them back, and show W49 to W52 in the dialog of that action where they apply

### Requirement 3: Grades of the Parts

**User Story:** As a student, I need each part of my grade to come from the right source so that I never get a wrong zero.

#### Acceptance Criteria

3.1 THE system SHALL use for each part and student, and also for a midterm or final with 0%, the first grade that exists in this order:

| Order | Source |
|-------|--------|
| 1 | The admin grade |
| 2 | The points of the submitted exam (`exam-taking` 10.5 and 10.6: also an attempt that ended by itself or without answers), from the moment its results are released, or the entered activities grade |
| 3 | After a transfer, the grade of the same part in the old enrollment (8.1) |
| 4 | For an exam: 0, from the moment its results are released, when the student submitted nothing |
| 5 | No grade |

3.2 THE system SHALL use order 4 only for a student whose enrollment started on or before the day the exam ended and did not end early before that day; any other student without a submission SHALL have no grade. An exam that ends at 00:00 ended on the day before (`exam-taking` 1.2)

3.3 WHILE the results of an exam are not released, or not yet visible to this student because of an own makeup exam (`question-bank-exams` 12.3), THE system SHALL NOT use order 2 or 4 for this exam; a final grade SHALL stay as it was and visible to the student. The same is true for order 4 while a grade of the old class (8.1) can still come: the student submitted the exam there and may not see the result yet, or has an own makeup exam there that has not ended

3.4 THE system SHALL never treat a missing activities grade as 0

3.5 THE system SHALL let admin enter an admin grade for any exam that is a part and any student, also when the exam did not take place in the site, with the input rules of 4.3 and 4.4

3.6 WHEN admin removes an admin grade ("إزالة علامة الإدارة"), THE system SHALL use the next source of 3.1

3.7 WHEN an exam result arrives or changes and an admin grade or a final grade exists, THE system SHALL keep the grade in use and add the result to the list of 7.5

### Requirement 4: Activities Grades

**User Story:** As a teacher, I need to enter the activities grades of my students on my phone, also in several steps, so that they are ready before the release.

#### Acceptance Criteria

4.1 THE system SHALL keep one activities grade per enrollment, entered as a number out of the activities percentage, for example "17 من 20"

4.2 THE system SHALL allow admin and every teacher with an open assignment to the offering to enter, change and clear it at any time before the student's grade is released, also when another teacher entered it

4.3 THE system SHALL accept digits 0123 and ٠١٢٣ and the decimal signs ".", "," and "٫"

4.4 WHEN the value is below 0, above the percentage of the part, not a number, or has more than 2 decimal places, THE system SHALL save nothing, mark the field and show "أدخل رقمًا بين 0 و[max]، بمنزلتين عشريتين على الأكثر"

4.5 WHEN a field is empty, THE system SHALL save "no grade", and show it as "لا توجد علامة", never as 0

4.6 THE page SHALL show all students of AS 19.3 on one page, sorted by name, with search, a filter by class, the filter "بلا علامة" and the text "بلا علامة: [count]"

4.7 WHEN the user chooses "حفظ العلامات", THE system SHALL save all changed grades in one request, show "تم حفظ العلامات", and apply LA 7.9 to LA 7.12 with this text

4.8 WHEN two people save grades of different students at the same time, THE system SHALL keep both

4.9 WHEN another person changed the grade of a student after the page was opened, and the user entered a different one, THE system SHALL save nothing, keep the user's values, and show "غيّر شخص آخر علامات بعض الطلاب، ولم يُحفظ شيء. راجع علاماتهم ثم احفظ مرة أخرى" with each of these students and the saved grade; WHEN the user saves again, THE system SHALL save the user's values

4.10 WHEN the activities percentage changed after the page was opened, THE system SHALL save nothing and show the message of AS 20.10

4.11 WHEN a grade was released after a teacher opened the page, THE system SHALL save the other students and show the names of the refused ones with "صدرت العلامة النهائية. التعديل للإدارة فقط"

4.12 WHILE the activities percentage is 0, THE page SHALL show "لا تُحتسب الأنشطة في هذا المقرر" and no fields

### Requirement 5: Calculation and Display

**User Story:** As a student, I need my grade calculated exactly so that a rounding error never decides whether I pass.

#### Acceptance Criteria

5.1 THE system SHALL calculate an exam part as points ÷ highest possible points × percentage, and the subject grade as the sum of its parts, without scaling the sum when the percentages do not total 100; an exam whose highest possible points are 0 SHALL have no grade

5.2 THE system SHALL keep an entered grade together with the percentage at the time of entry, and scale it as in 5.1 when the percentage changes

5.3 THE system SHALL calculate all grades as exact fractions, from the points and entered grades and never from a rounded value

5.4 THE system SHALL give a subject the result ناجح when its exact final grade is equal to or above the pass mark, and لم ينجح when it is below

5.5 THE system SHALL round only for display, to one decimal place with halves up, and show no decimal place for a whole number, for example 83.9 and 85; WHEN the percentages do not total 100, it SHALL show the final grade as "[grade] من [total]"

5.6 WHEN rounding would show a grade below the pass mark as the pass mark, or a grade below its maximum as the maximum, THE system SHALL round it down, for example 59.96 as 59.9

5.7 WHILE a subject grade is partial, THE system SHALL show "علامة جزئية: [sum] من [total] حتى الآن" with the sum and the percentages of the parts that have a grade the viewer may see, and SHALL NOT show ناجح or لم ينجح

5.8 THE system SHALL keep the pass mark for each academic year, a whole number from 1 to 100; the first year SHALL start with 60 and each new year with the value of the year before it

5.9 WHEN admin changes the pass mark of an academic year, THE system SHALL apply it to all offerings of that year only, and show warnings W50 and W52 where they apply

5.10 WHEN the pass mark is not valid, THE system SHALL reject the request with error message "علامة النجاح يجب أن تكون رقمًا صحيحًا بين 1 و100"

5.11 THE system SHALL give exactly the results of these examples:

| # | Case | Exact calculation | Shown |
|---|------|-------------------|-------|
| 1 | 40/40/20. Midterm 17 of 20 points, final 45 of 60, activities 17 of 20 | 34 + 30 + 17 = 81 | 81، ناجح |
| 2 | Example 1 after a change to 30/50/20 | 25.5 + 37.5 + 17 = 80 | 80، ناجح |
| 3 | Example 1 after the activities change to 10, total 90 | 34 + 30 + 8.5 = 72.5 | 72.5 من 90، ناجح |
| 4 | Midterm 10 of 30, final 20 of 30, activities 20 of 20 | 13.33… + 26.66… + 20 = 60 | 60، ناجح |
| 5 | Midterm 10 of 20, final 10 of 20, activities 19.96 of 20 | 20 + 20 + 19.96 = 59.96 | 59.9، لم ينجح |
| 6 | Example 1 before the final. The activities are entered but not released | Student 34. Teacher 34 + 17 = 51 | Student: 34 من 40 حتى الآن. Teacher: 51 من 60 حتى الآن |
| 7 | Example 1, but nothing submitted in the final and no makeup | 34 + 0 + 17 = 51 | 51، لم ينجح |
| 8 | Example 1, transfer after the midterm to an offering with 30/50/20 | 17 ÷ 20 × 30 = 25.5 | 25.5 من 30 حتى الآن |
| 9 | Semester 1: 85, 75 and 91.6. Semester 2: 80 | 83.866…; year (83.866… + 80) ÷ 2 = 81.933… | 83.9; year 81.9, not 82 |
| 10 | Semester 50, 75, 91.6, then the first subject repeated with 75 | 72.2, then 80.533… | 72.2, then 80.5 |
| 11 | Year 1: 85, year 2: 75, year 3 not finished | (85 + 75) ÷ 2 = 80 | 80 |
| 12 | Started in year 3. Year 3: 82, year 4: 78 | (82 + 78) ÷ 2 = 80 | 80 |

### Requirement 6: Release of Subject Grades

**User Story:** As an admin, I need to release the grades of a subject when they are complete so that students get one final grade.

#### Acceptance Criteria

6.1 THE system SHALL allow only admin to release subject grades, for one or several offerings in one action, and only after a confirmation dialog

6.2 THE page "إصدار العلامات" SHALL show for each offering the total of the percentages and the number of students who are ready, not ready and released, with the filters academic year, semester, class and "جاهزة للإصدار"

6.3 THE system SHALL treat a student as ready when the enrollment did not end early and every part has a grade

6.4 WHEN admin releases an offering, THE system SHALL release the grades of all ready students, except those whom admin takes out, and show warnings W46 to W48 and W56 where they apply

6.5 THE page SHALL show the name of each student who is not ready with the missing parts

6.6 WHEN admin selects such students, chooses "احتساب الناقص صفرًا" and confirms, THE system SHALL save an admin grade of 0 for each missing part, also for the activities, so that the students become ready

6.7 WHEN no student is ready, THE system SHALL release nothing and show "لا توجد علامات مكتملة لإصدارها"

6.8 WHEN a grade is released, THE system SHALL show it to the student from the next request, with all its parts and ناجح or لم ينجح

6.9 WHEN students join the offering or become ready later, THE system SHALL let admin release their grades with the same action, without a change for the others

6.10 WHEN admin chooses "إلغاء الإصدار" for students and confirms W51, and W52 where it applies, THE system SHALL make their grades partial again and open them for teachers (4.2)

6.11 THE system SHALL allow a release at any time, also before the end of the semester and for past semesters

### Requirement 7: Changes after Release

**User Story:** As an admin, I need to correct a grade at any time and see the effect first so that mistakes are repaired without surprises.

#### Acceptance Criteria

7.1 WHILE a grade is final, THE system SHALL allow only admin to change its parts, and SHALL refuse a teacher with the text of 4.11

7.2 WHEN admin changes a grade that the student already sees, THE system SHALL show warnings W49 to W52 where they apply, and save only after the confirmation

7.3 WHEN a change leaves a final grade with a part that has no grade, THE system SHALL end its release after W51; admin releases it again when it is complete

7.4 WHEN admin corrects an answer, removes a question or changes points after students see the grade (spec 6), THE system SHALL show W49 to W52 in the dialog of that action and, after the confirmation, recalculate the grades of all its students at once, except students with an admin grade (3.7)

7.5 THE system SHALL show admin the list "نتائج امتحانات بانتظار القرار" of the results of 3.7, for example from a makeup exam after the release, each with the grade in use, the new grade and the buttons "اعتماد النتيجة" and "إبقاء العلامة الحالية". After a transfer, the results of the old class SHALL come to it too while their grades count in the new one (8.1)

7.6 WHEN admin chooses "اعتماد النتيجة", THE system SHALL remove the admin grade if there is one, use the exam result and apply 7.2; WHEN admin chooses "إبقاء العلامة الحالية", THE system SHALL remove the entry from the list and change no grade

7.7 WHEN a final grade changes, THE system SHALL recalculate the semester, year and overall grades that use it, also for past years

7.8 WHEN a final grade changes after a year result was recorded for the main class, THE system SHALL NOT change the result, the class label or a later class; admin can change them with AS 14.11

7.9 WHEN a final grade changes and no year result is recorded, THE system SHALL check Requirement 10 again

### Requirement 8: Transfer, Leaving and Mistakes

**User Story:** As a student who changes class, I need my grades to come with me so that I do not lose my work.

#### Acceptance Criteria

8.1 WHEN a transfer links two enrollments in the same subject (AS 13.4), THE system SHALL use the grades of the midterm, the final and the activities of the old enrollment for the same part of the new one (order 3 in 3.1), scaled to the new percentages, also when the old exam results are released or corrected later

8.2 WHEN the old enrollment has only a 0 for a missing submission, THE system SHALL use it only if the same exam of the new offering ended before the transfer date

8.3 THE system SHALL NOT move grades of additional exams. The student SHALL have no grade in an additional exam of the new offering that ended before the transfer date, until admin enters one or grants a makeup exam

8.4 WHEN the student submits the same exam or gets an activities grade in the new offering, THE system SHALL use the new grade

8.5 THE system SHALL show a moved grade to admin with the old class, and to the new teachers with the word "منقولة" only

8.6 WHEN both classes share the offering (AS 13.3), THE system SHALL keep all grades unchanged

8.7 WHEN a transfer is undone (AS 12.1), THE system SHALL use the grades of the old enrollment again and keep those of the new one in the history

8.8 WHEN an enrollment ended early, THE system SHALL NOT release a final grade for it and SHALL NOT count it in any average or year result

8.9 WHEN an enrollment ended early without a transfer, THE system SHALL show the student a partial grade from the exams the student submitted, after their results are released, and the activities grade entered before the end, and let only admin change them

8.10 WHILE a membership is marked "أُضيف بالخطأ", THE system SHALL show its grades only to admin and count them nowhere

8.11 THE system SHALL report activities grades, admin grades and semester recitations to the check of AS 21.12, so that warning W16 appears

### Requirement 9: Semester, Year and Overall Grades

**User Story:** As a student, I need averages that count each subject once, in its own year, so that repeating a subject improves the right year.

#### Acceptance Criteria

9.1 WHEN a student has several final grades in the same subject, THE system SHALL count only the one from the latest semester, also when it is lower; for the same semester it SHALL count the enrollment that was created last

9.2 THE system SHALL count each subject in its counted study year (AS 10.1) and in this semester: for a repeat, the semester of the first completed enrollment; for a left-out subject, the semester in which the class had it; otherwise, the semester of the offering

9.3 WHILE a repeat has no final grade, THE system SHALL keep counting the older final grade

9.4 WHEN a student repeats a year, THE system SHALL keep counting the grade of each subject that the student does not repeat

9.5 THE system SHALL calculate the semester grade as the average of its subjects with equal weight, and the year grade as 50% semester 1 and 50% semester 2

9.6 WHILE a subject of a semester has no final grade or is left out, THE system SHALL show the average of the final grades so far with "علامة جزئية (المواد المحسوبة: [count] من [total])"; WHEN there is no final grade yet, THE system SHALL show no number and not the word "علامة جزئية", and the student SHALL see "لم تصدر العلامة بعد" in its place

9.7 THE system SHALL treat a study year as finished when the latest year result of the student for it is ناجح, all its subjects have a final grade and none is left out; until then it SHALL show the average of its semester grades so far with "علامة جزئية", and before the first final grade the same as in 9.6

9.8 WHEN a finished study year has subjects of only one semester, for example because the site started in the middle of the year, THE system SHALL use the grade of that semester as the year grade and show beside it "محسوبة من [semester] فقط"

9.9 THE system SHALL calculate the overall grade as the average of the finished study years with equal weight, and show the names of these years beside it

9.10 WHEN no study year is finished, THE system SHALL show "يظهر المعدل العام بعد إكمال سنة دراسية"

9.11 WHEN a student takes a single subject of a study year that the student did not study in the site, THE system SHALL show it under that year as partial and not count the year in the overall grade

9.12 THE system SHALL NOT use partial subject grades, demo exams, practice exams, recitations or attendance in any average, and SHALL NOT give a semester, year or overall grade a pass or fail result

### Requirement 10: Automatic Year Result and Move

**User Story:** As an admin, I need students without a failed subject to move up by themselves so that I only decide the special cases.

#### Acceptance Criteria

10.1 WHEN a release or a later change leaves a student in this situation, THE system SHALL record the result ناجح for the main class as an automatic change (AS 21.10):

- the main membership is open and has no year result
- every enrollment of the student in that academic year that did not end early has a final grade, also those with other classes
- at least one of them is a semester 2 subject of the main class
- no subject of the student, of any study year, has لم ينجح as its counting grade (9.1)

10.2 WHEN 10.1 recorded the result and the study year is 1 to 3, THE system SHALL place the student in the next class of the old class with all its subjects, as an automatic change

10.3 WHEN the placement is stopped (AS 21.11), THE system SHALL keep the result ناجح and show the student on the list of AS 15.1 with the reasons of AS 15.2 and the text of every warning that stopped it, each reason only once

10.4 WHEN the year 3 recitation of a student who waits after 10.2 becomes اجتاز, admin sets or changes the next class, or the account is reactivated, THE system SHALL try the placement again; admin can also start it with "إعادة المحاولة"

10.5 THE system SHALL NOT place a student automatically whose result admin recorded by hand, or in a class where the student's membership is marked "أُضيف بالخطأ"

10.6 WHEN only the last condition of 10.1 is missing, THE system SHALL record no result and show the student to admin on the list "طلاب بانتظار قرار الإدارة" with class, failed subjects and grades, and a link to record the result (AS 14.1)

10.7 WHILE the main class has only semester 1 grades for the student, THE system SHALL record no year result

10.8 A left-out subject SHALL NOT stop 10.1; its study year stays unfinished (9.7)

10.9 THE system SHALL NOT use the semester, year or overall grade, or the semester recitation, to decide a year result

10.10 WHEN admin records a year result by hand, THE system SHALL show the final grades, failed subjects and subjects without a final grade, and the warnings W53 and W54 where they apply

10.11 WHEN all enrollments of a subject-only membership that did not end early have a final grade, THE system SHALL record its result automatically, also before the end of the semester: ناجح when all are passed, otherwise لم ينجح; WHEN a later change of a grade changes this, THE system SHALL change the result, unless admin recorded it by hand

10.12 THE system SHALL save a release first and then handle each student separately, so that a failure for one student changes neither the release nor other students; it SHALL show such a student on the list of 10.6 with "تعذّر النقل التلقائي" and the button "إعادة المحاولة"

10.13 WHEN a release leaves students of this release in one of these situations, THE release page SHALL show a summary "نتائج السنة" below its message, with the number of students in each and a link to where they are:

- moved up by 10.2, for each new class
- ناجح in study year 4
- ناجح and on the list of AS 15.1, with the number for each reason of AS 15.2
- لم ينجح, recorded by admin before, and on the list of AS 15.1
- on the list of 10.6

It SHALL show only what was saved, no names, and nothing when no student is in one of them, for example after semester 1. THE release page SHALL link to a page "ملخص آخر إصدار" that shows admin the same summary for the last release that was not ended, with its date and the numbers of now

### Requirement 11: Semester Recitation

**User Story:** As an admin or teacher, I need to record whether a student recited the required hizb so that it appears beside the grades.

#### Acceptance Criteria

11.1 THE system SHALL let admin choose for each study year and semester one or more required hizb numbers from 1 to 60, and refuse other values with error message "رقم الحزب يجب أن يكون بين 1 و60"

11.2 THE system SHALL record for each student at most one result per semester of an academic year, اجتاز or لم يجتز without a number, with the date, today filled in, and the checks of AS 16.2 and AS 16.3

11.3 THE system SHALL use the study year of the student's main class in that semester; a student without a main class SHALL need no semester recitation

11.4 THE system SHALL save the required hizb numbers with each result, so that a later change of 11.1 applies only to new results

11.5 WHILE no hizb is set for the study year and semester, THE system SHALL accept no result and show "لم يُحدَّد الحزب المطلوب لهذا الفصل", and to a teacher also "تواصل مع الإدارة"

11.6 THE system SHALL allow admin to record a result for any student, and a teacher only for a student with an enrollment that did not end early in an offering of that semester to which the teacher has an open assignment

11.7 THE system SHALL let the user record several students of one class on one page and save them with one button, with LA 7.9 to LA 7.12 and the text "تم حفظ التسميع", for a semester that has started

11.8 WHEN a result is already recorded, THE system SHALL refuse a teacher with error message "سُجّلت نتيجة التسميع من قبل. التعديل للإدارة فقط", also when two teachers save at the same time, and save the other students

11.9 THE system SHALL allow only admin to change or cancel a result, with a confirmation, and keep the old values visible to admin

11.10 THE system SHALL show the result to the student from the next request as "تسميع [hizb]: [result]", where [hizb] is "الحزب [numbers]" for one number, "الحزبين [numbers]" for two and "الأحزاب [numbers]" for more, separate from the grades, or "لم يُسجَّل بعد"

11.11 THE system SHALL NOT use this result in any grade, subject result, year result, class label or move, also not in the move to study year 3

### Requirement 12: Student Pages

**User Story:** As a student, I need to see my grades and what is still missing so that I know where I stand.

#### Acceptance Criteria

12.1 THE system SHALL provide a page "علاماتي", linked from the student dashboard and from the bar of links on every student page (the bar has five places, so "موادي الحالية" is only on the dashboard), with the overall grade, and below it each study year and semester, newest first, with its grade, subjects and semester recitation

12.2 THE system SHALL show for each subject its parts with grade and percentage. A part without a grade SHALL show "لم تصدر العلامة بعد"

12.3 THE system SHALL show the student an exam grade from the moment its results are released, and the activities grade and admin grades of exams without released results only with the release of the subject grade, except in the case of 8.9

12.4 WHEN an exam grade is 0 because nothing was submitted, THE system SHALL show "لم يُقدَّم الامتحان" beside it

12.5 WHEN a subject was repeated, THE system SHALL show the counting grade with the word "إعادة" in its counted year and semester, and the older ones under "نتائج سابقة" with class and academic year

12.6 THE student's class page (AS 19.7) SHALL show the grades the student got in that class, for every label, also when a repeat replaced them; for a subject moved by a transfer it SHALL show "انتقلت علامات هذه المادة إلى صف آخر"

12.7 THE system SHALL NOT tell a student who entered or changed a grade, that it is an admin grade, that a release is being prepared, or any grade, average or number of other students

12.8 WHEN the student has no grade to show, THE page SHALL show "لا توجد علامات بعد"

### Requirement 13: Teacher and Admin Pages

**User Story:** As a teacher or admin, I need all grades of an offering in one place so that I find missing ones quickly.

#### Acceptance Criteria

13.1 WHEN a teacher opens an assigned offering, THE system SHALL show for each student of AS 19.3 the parts, the subject grade or partial grade, whether it is released, and the semester recitation

13.2 THE system SHALL show teachers and admin exam grades on the pages of this spec only after the results of the exam are released, and entered activities grades at once; the attempts on the exam page follow `exam-taking` 12.3

13.3 THE system SHALL NOT show a teacher the data of AS 19.5, averages, grades of other offerings, year results, that a student repeats the subject, or who entered or changed a grade

13.4 THE admin's offering page (AS 18.4) SHALL show the same data for all students, also those whose enrollment ended early, and for each grade its source (3.1), who saved it, when, and all earlier values

13.5 THE student's academic record (AS 18.5) SHALL show admin all grades, averages, older results and semester recitations of the student

13.6 THE admin dashboard SHALL show the number of offerings that are ready to release, of students on the list of 10.6 and of entries on the list of 7.5, each with a link

13.7 THE system SHALL show the lists of admin in pages of 20, the offerings of the release page in pages of 10 because each has the names of all its students, "لا توجد نتائج" when a list is empty, and the message of AS 18.11 for an ID that does not exist

### Requirement 14: Permissions

**User Story:** As the academy, we need every request checked on the server so that nobody sees or changes grades without permission.

#### Acceptance Criteria

14.1 THE system SHALL allow only admin to change percentages, the pass mark, the required hizb and admin grades, to release grades or end a release, and to use the lists of 6.2, 7.5 and 10.6

14.2 WHEN a teacher or student calls an action that this spec does not allow them, THE system SHALL change nothing and return the error message of AS 20.2; only a teacher who teaches the student (4.2, 11.6) SHALL get the texts of 4.11 and 11.8 instead

14.3 WHEN a teacher requests grades of an offering without an open assignment, a student requests grades of another person, or either opens an admin page of this spec, THE system SHALL return no data and show the message of AS 20.4, and answer the same way for an ID that does not exist

14.4 WHEN admin ends a teacher's assignment, THE system SHALL refuse that teacher's next request for the grades of the offering, also when the page is already open

14.5 THE system SHALL NOT send a student a grade that 12.3 does not show yet, or any sign that it exists, including in API responses

14.6 WHEN a visitor without a valid session opens a page or calls an action of this spec, THE system SHALL apply AS 20.3

14.7 THE system SHALL take the identity of the user from the session (AS 20.8), and send to the browser only the data that the page of that role shows

### Requirement 15: Audit and Safe Changes

**User Story:** As an admin, I need a record of every grade change so that I can answer questions about it later.

#### Acceptance Criteria

15.1 WHEN a change of this spec is saved, THE system SHALL record an audit log entry in the same transaction (FA 14.16), with one of these actions:

| Change | Action |
|--------|--------|
| Percentages changed | `grade_percentages_changed` |
| Pass mark changed | `pass_mark_changed` |
| Activities grade entered, changed or cleared | `activities_grade_recorded`, `activities_grade_changed`, `activities_grade_cleared` |
| Admin grade saved or removed | `admin_grade_saved`, `admin_grade_removed` |
| Exam result of 7.5 accepted or not used | `exam_result_accepted`, `exam_result_declined` |
| Subject grade released, or its release ended | `subject_grade_released`, `subject_grade_release_ended` |
| Final grade changed by percentages or a corrected exam answer | `subject_grade_recalculated` |
| Required hizb changed | `recitation_hizb_changed` |
| Semester recitation recorded, changed or cancelled | `semester_recitation_recorded`, `semester_recitation_changed`, `semester_recitation_cancelled` |

15.2 THE system SHALL record a separate entry for each student, with the offering, the class, the old and new values and the confirmed warnings (AS 1.9), and one entry for the offering when percentages change

15.3 THE system SHALL record automatic results and placements with the actions of AS 21.1, marked as automatic (AS 21.6)

15.4 WHEN the new value is the same as the old one, THE system SHALL save nothing and record no entry

15.5 WHEN the audit entry cannot be saved, THE system SHALL save no part of the change

15.6 THE system SHALL NOT write phone numbers, any part of ID numbers, or exam questions and answers in these entries

15.7 THE system SHALL never delete a grade or a recitation result, and SHALL refuse deletion in the database

15.8 THE system SHALL change data only through a submitted request, and apply AS 20.9 to a request sent twice and AS 20.10 to data that changed after the page was opened

15.9 WHEN a release and a change of the same grade arrive at the same time, THE system SHALL save them one after the other, so that a released grade always matches its parts and a teacher's change never comes after the release

15.10 THE development seed SHALL add partial, ready and final grades, a failed subject, a repeat and both recitation results

## Decisions

The project owner answered or accepted these on 2026-12-27.

| # | Question | Decision |
|---|----------|--------------------|
| 1 | The site may start in the middle of a year, so some students have only semester 2 of that year in the site. How is their year grade calculated? | From that one semester alone, with a note beside it. The year counts in the overall grade |
| 2 | A student moved up with a failed subject and still has not passed it. At the end of the next year all other subjects are passed. Does the student move up automatically again? | No. The student waits on a list, and admin decides |
| 3 | Is the semester recitation only passed or not passed, or does the teacher enter a number out of 100 with the pass mark 60? | Only passed or not passed, like the year 3 recitation. The pass mark 60 is for subjects |
