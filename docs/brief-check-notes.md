# Every promise of the owner, and its proof

W = tried in the browser on the built site. T = a test whose text proves the sentence (named, not run again here). S = SQL or a search in the code.

done as written: 237, done differently: 10, missing: 2, more than asked: 19, contradiction: 5. Together 273.

## Brief: overview and admin freedom

| # | Promise | Sort | Proof |
|---|---|---|---|
| 1 | The entire UI is Arabic, RTL and mobile-first | done as written | W: 173 pages at 360 px in 4 roles, none wider than the screen |
| 2 | Roles: admin, teacher, student | done as written | W: three roles, each with its own main page |
| 3 | A broken academic rule shows a warning, admin can confirm and continue | done as written | W: 40 of the 47 warnings raised and continued; the other 7 (W9, W15, W24, W26, W36, W48, W54): T tests/integration/academics, lectures, exams, grades |
| 4 | Example: a fourth subject in a semester | done as written | W: W1, 4th, 5th and 6th subject |
| 5 | Example: year 3 without the recitation | done as written | W: W11, student added |
| 6 | The change is audited | done as written | S: the 40 continued warnings are all in `audit_logs.details.warnings`; T for the other 7 |
| 7 | Admin can also change any result | done as written | W: exam grade, activities, year result; T tests/integration/grades/admin-grade, academics/recitations |
| 8 | The audit log and history cannot be deleted | done as written | S: DELETE on `audit_logs` and `enrollments` refused by the database |
| 9 | Exact duplicates are refused | done as written | W: same ID number; T constraints.test |
| 10 | Impossible dates are refused | done as written | T tests/integration/academics/years-subjects, lectures/create, exams |
| 11 | Admin cannot deactivate the own account or the last admin | done as written | W: no button on the own row; T tests/integration/account-status |
| 12 | New admin accounts only with the server command | done as written, then changed by the owner on 2026-12-28: also in the site, after a confirmation | W: the form offers only معلم and طالب; T create-admin.test. Since the change: T account-create.test, "creating an admin" |
| 13 | "Academic rules never block admin": the ID number must have exactly 9 digits | more than asked | W: 8 digits and a passport number (A1234567) refused, no way to continue |
| 14 | "Academic rules never block admin": the phone number must be 05… (also +970 / +972) | more than asked | W: +962791234567 refused, no way to continue |
| 15 | "Academic rules never block admin": a class that shares an offering cannot get another academic year | more than asked | W: refused with "أزل المواد المشتركة أولًا" |
| 16 | "Academic rules never block admin": a started exam cannot go back to a draft | more than asked | W: button hidden; "إلغاء الامتحان" (W31) does nearly the same |
| 17 | "Academic rules never block admin": the start of a started exam cannot move to the future | more than asked | W: refused |
| 18 | "Academic rules never block admin": no second open makeup exam for one student | more than asked | T tests/integration/exams/makeups; admin changes the dates of the first one |
| 19 | "Academic rules never block admin": no semester recitation before the required hizb is set | more than asked | T tests/integration/grades/recitations |

## Brief: accounts

| # | Promise | Sort | Proof |
|---|---|---|---|
| 20 | No public sign-up | done as written | W: /register, /signup, /sign-up, /activate give 404; no link on the login page |
| 21 | An admin creates every account | done as written | W |
| 22 | Login uses only phone number + ID number, for every role | done as written | W: two fields; T login.test "lets the %s in immediately, also the first time" for ADMIN, TEACHER, STUDENT |
| 23 | No password and no activation code | done as written | W: fields phoneNumber, idNumber, rememberMe |
| 24 | The user enters immediately, also the first time | done as written | T login.test, the same test |
| 25 | Admins have no extra step | done as written | T login.test, the same test; W |
| 26 | ID numbers are unique per person | done as written | W: "رقم الهوية مستخدم بالفعل" |
| 27 | Phone numbers may be shared | done as written | W: second account with the same phone created; T login.test "finds the right person when two share a phone" |
| 28 | 5 failures for a phone + ID within 15 minutes lock it for 15 minutes | done as written | T rate-limit.test "locks the phone + ID when the 5th failure is recorded" |
| 29 | 20 failures for any phone number lock that phone | done as written | T rate-limit.test |
| 30 | 20 failures for any ID number lock that ID number | done as written | T rate-limit.test |
| 31 | 200 failures from an IP lock that IP | done as written | T rate-limit.test |
| 32 | All use the same error message | done as written | T login.test: LOCKED is one answer for all; wrong phone and wrong ID get the same answer (also W) |
| 33 | "when both numbers belong to an active account": a deactivated account reads "الحساب غير نشط. تواصل مع الإدارة" | done differently | W; only when both numbers are right, so it tells nothing to others |
| 34 | ID numbers are stored as HMAC-SHA256 plus the last 4 digits | done as written | S: table users has only id_number_hmac and id_number_last4 |
| 35 | ID numbers are masked in the UI | done as written | W: ****0001 for admin; no mask at all in 70 pages of teacher and students |
| 36 | ID numbers are never logged | done as written | S: no phone or 9-digit number in audit_logs; T login.test "leaves no secrets" |
| 37 | A changed phone or ID number logs that user out everywhere | done as written | T account-edit.test "end at once when the %s number of another user changes" |
| 38 | … also for an admin who changes the own number | done differently | T account-edit.test: the own session stays |
| 39 | Removing a person deactivates; academic history is never deleted | done as written | T account-status.test; S trigger |

## Brief: academic structure

| # | Promise | Sort | Proof |
|---|---|---|---|
| 40 | 4 study years, 2 semesters | done as written | W: forms |
| 41 | 3 subjects in each semester | done as written | W: W2 with a fourth |
| 42 | Admin sets the start and end of the academic year | done as written | W |
| 43 | Default September 1 to June 30 | done as written | W: form filled with 2027-09-01 and 2028-06-30 |
| 44 | A new first-year intake opens every academic year | done as written | T pages-structure: the note "لا يوجد صف للسنة الأولى في هذا العام" |
| 45 | A class belongs to one academic year and one study year | done as written | W |
| 46 | Several classes per study year, any number, any time of the year | done as written | W: two classes created in December |
| 47 | Each subject has a book | done as written | W |
| 48 | When creating a class, admin picks subjects from the subject list | done as written | W |
| 49 | An offering is a subject in a semester with teacher(s) | done as written | W |
| 50 | One offering can serve several classes | done as written | W: الفقه serves two classes, one exam |
| 51 | Several teachers of an offering have equal access | done as written | T academics/access.test, exams/access: only "open assignment" is asked |
| 52 | Students belong to a class and are enrolled per offering | done as written | W |
| 53 | A student may repeat a whole year or failed subjects | done as written | T journey-repeat; W: seed student 10 |
| 54 | Normally at most 3 subjects, repeated ones included; admin is warned above 3 and can continue | done as written | W: W1 |
| 55 | When a student repeats, admin chooses which new subjects to keep | done as written | T academics/pages-placement "places the student with a new subject and a repeat" |
| 56 | A subject left out is taken later, its year stays unfinished | done as written | W: "مواد مؤجلة … غير مكتملة"; T averages.test 9.7 |
| 57 | No failed subject: moves automatically | done as written | T grades/automatic-moves "from study year %i to the next class with all its subjects" |
| 58 | To year 3 only with the 2 juz' recitation | done as written | T grades/automatic-moves "to study year 3 needs the year 3 recitation" |
| 59 | … a class of year 4 for a student without this recitation gives no W11 | done differently | W: only W10 and W12 were shown |
| 60 | Admin sets a next class for each class | done as written | W: field "الصف التالي" |
| 61 | Without it the student waits on a list | done as written | T grades/automatic-moves "no next class"; W /admin/waiting |
| 62 | With failed subjects admin decides: move or keep | done as written | W: "طلاب بانتظار قرار الإدارة"; T grades/lists |
| 63 | Admin can give any student any subject | done as written | W: a year 2 subject to a year 1 student |
| 64 | The old label follows admin's choice: ناجح or لم ينجح | done as written | W; T academics/year-results |
| 65 | Students of years 2 to 4 are added directly to their class | done as written | T academics/add-students "can start in year 4 without earlier years" |
| 66 | Their overall grade counts only years studied in the site | done as written | T averages.test 9.9 and 9.11 |
| 67 | After a change of class the grades of the same subject move with the student | done as written | T grades/facts "the grades of the old class come along" |
| 68 | … not the grade of an additional exam of the old offering | done differently | T subject.test "an additional exam does not move": the new offering has no such part |
| 69 | … and admin can correct them | done as written | T grades/admin-grade (8.1) |
| 70 | Teachers see only the name and class, not the phone number | done as written | W: 0 phone numbers and 0 masks in 42 teacher pages; T exam-taking "has no phone number" |
| 71 | Repeated subjects count toward their original study year only | done as written | W: repeated الحديث stands under السنة الأولى; T averages.test 9.1 |
| 72 | Admin adds and removes students in classes and offerings, and teachers | done as written | W |
| 73 | A student keeps every class they were ever in | done as written | W: leaving, transfer |
| 74 | Leaving, removal, passing or failing never hides the class or its books | done as written | T books/access-students 5.1; W after leaving |
| 75 | Labels: حالي، ناجح، غادر الصف، لم ينجح | done as written | W: حالي, ناجح, غادر الصف; T academics/pages-student, year-results for لم ينجح |
| 76 | "غادر الصف" for leaving and removal; admin sees the exact reason and date | done as written | W: "السبب: سفر العائلة", date and admin; the student sees only the label |
| 77 | A repeating student sees the old and the new class with their labels | done as written | W: student 10 |
| 78 | Removing only ends the enrollment, never deletes | done as written | S trigger |
| 79 | "أُضيف بالخطأ": the student does not see the class, admin still sees it | done as written | W: "لم تُسجَّل في أي صف بعد" |
| 80 | This is meant for a student without attendance, exam or grade there | done as written | W: W16 warns, admin can continue |

## Brief: books

| # | Promise | Sort | Proof |
|---|---|---|---|
| 81 | Students and teachers read online or download | done as written | W: "قراءة" and "تحميل" |
| 82 | PDF up to 500 MB | done as written | T unit/books/editions, e2e books-large |
| 83 | A new book starts from an academic year; earlier classes keep theirs | done as written | T books/access-students 5.8, access.test |
| 84 | A better scan replaces the file for everyone | done as written | T books/changes "makes it the current file, and keeps both" |
| 85 | A teacher keeps the books of every subject ever taught, also after removal | done as written | T books/access "keeps the book after the assignment ended" |
| 86 | A student reads the books of any past class | done as written | W after leaving; T books/access-students |
| 87 | … and sees the own attendance and grades of that time | done as written | W: class page after leaving |
| 88 | After leaving: no lectures added after that date | done differently | FIXED in this task: a student who left after the end of the semester still saw later lectures of the completed subject |
| 89 | After leaving: no official exams added after that date, and none can be taken | done as written | W: future exam 403, open exam 403 |
| 90 | Practice exams also for subjects of past classes | done as written | W: after leaving |
| 91 | A deactivated account has no access | done as written | W: "الحساب غير نشط. تواصل مع الإدارة"; T session.test |
| 92 | No text extraction from books in version 1 | done as written | S: no such code or package |

## Brief: lectures and attendance

| # | Promise | Sort | Proof |
|---|---|---|---|
| 93 | Admin schedules dates and times per offering | done as written | W |
| 94 | The teacher records present or absent for each lecture | done as written | W; T lectures/saving |
| 95 | Students see upcoming lectures and the days they attended or missed | done as written | W |
| 96 | The teacher can change it until the end of the same day | done as written | W: past lecture is read-only with the reason; T lectures/saving at 21:00 UTC |
| 97 | After that only admin | done as written | T lectures/route "has the text for a teacher after the day, and saves for admin" |
| 98 | All changes are audited | done as written | S: attendance_recorded; T lectures/saving |
| 99 | After a change of class attendance stays with the old lectures; student and admin see it, admin can change it | done as written | T lectures/list "a transfer to another offering" |
| 100 | Attendance does not affect grades or passing | done as written | S: no grade query reads attendance; W: beside the grade only as numbers |

## Brief: question bank and official exams

| # | Promise | Sort | Proof |
|---|---|---|---|
| 101 | Every offering starts with a midterm and a final | done as written | W: exam_created twice for each new offering |
| 102 | Only admin adds exams with a percentage | done as written | W: the teacher has only "إضافة امتحان تجريبي"; T exams/permission-matrix |
| 103 | Admin and teachers can create demo exams (0%) | done as written | W |
| 104 | Multiple choice with exactly one correct answer | done as written | T question-bank content; database checks |
| 105 | One bank per subject, the same after a new book | done as written | S: questions belong to the subject |
| 106 | Difficulties easy, medium, hard | done as written | W |
| 107 | Admin imports Word files | done as written | T journey-year, question-import tests |
| 108 | The Aiken format in Arabic with a difficulty line, 4 options, an empty line between | done as written | T unit/question-import |
| 109 | Without the difficulty line it is متوسط | done as written | T unit/question-import |
| 110 | Before saving the site shows all questions and marks mistakes | done as written | T e2e question-bank; journey-year shows the totals |
| 111 | Verses and hadiths with tashkeel, never fill-in questions | done as written | S: no "أكمل" in seeds and guides |
| 112 | Teachers see the whole bank and select, or write their own | done as written | W: "بنك الأسئلة", "إضافة أسئلة" |
| 113 | Points per question, default 1 | done as written | T exams/questions "with 1 point"; W |
| 114 | Practice uses the same bank and may contain exam questions | done as written | T practice/create "also those of exams"; W: a practice question of a real exam |
| 115 | An exam has a start and end, and a duration in minutes | done as written | W |
| 116 | One attempt | done as written | W: "لك محاولة واحدة"; T exam-taking "20 of one student at once give one attempt" |
| 117 | Autosave | done as written | W; T exam-taking |
| 118 | Auto-submit when time ends | done as written | T exam-taking "is exact to the millisecond" |
| 119 | Optional shuffling of questions and answers | done as written | W: two switches; T "shuffles for each attempt again" |
| 120 | While an exam is open, admin and the teachers can share its link | done as written | W: "مشاركة في واتساب", "نسخ الرابط", only while it runs |
| 121 | A student logs in and then reaches the exam | done as written | W: /login?exam=…; T exam-taking "returns the %s to the exam" |
| 122 | One exam for several classes with one link | done as written | W: الفقه midterm |
| 123 | Questions before the exam: open and checkboxes, only by admin | done as written | W; T exams/intro "only admin" |
| 124 | Admin chooses which are required to continue | done as written | W: "أجب عن الأسئلة المطلوبة للمتابعة" |
| 125 | No points, and the time starts after them | done as written | W; T exam-taking/start |
| 126 | "After the first student starts, exam content is locked" | done differently | W: locked for the teacher; admin can correct after W28. Allowed by "admin can do what ever he wants" |
| 127 | Editing a bank question never changes past exams | done as written | T exams "an exam keeps its version when the bank gets another one" |
| 128 | After submitting only a confirmation | done as written | W: "تم إرسال الإجابات", time, and when the results come |
| 129 | No grades or correct answers before the release, also in API responses | done as written | W: 52 responses of a whole exam read, no answer; T exam-taking secrecy tests |
| 130 | The release is after the end date and the last makeup exam, for everyone at once | done as written | W: end + 24 hours; T exams/release |
| 131 | Admin and teachers see the correct answers earlier | done as written | W: teacher preview |
| 132 | No submission means zero | done as written | W: "0 · لم يُقدَّم الامتحان" |
| 133 | … except for a student who joined after the exam, or whose grade moved with a transfer | done differently | T grades/subject; fair, and admin can enter 0 |
| 134 | Admin can grant individual makeup exams | done as written | W |
| 135 | Students request with a reason; admin approves or rejects | done as written | W; T exams/requests |
| 136 | A request is possible until 24 hours after the end | done as written | T exams/requests "to the millisecond" |
| 137 | Only one request per exam, also after a rejection | more than asked | T exams/requests "only once"; admin can still give one directly |
| 138 | Results wait for this time and every undecided request | done as written | T exams/release "waits for makeup exams and requests" |
| 139 | Demo exam: a request until it ends | done as written | T exams/requests |
| 140 | Makeup exams must end before the next semester starts | done as written | W: W32, admin can continue |
| 141 | Results only after all makeup exams end | done as written | T exams/release |
| 142 | A makeup exam after visible results: warning, and results stay visible to the others | done as written | W: W30; T "a later makeup exam hides the results only from its student" |

## Brief: percentages

| # | Promise | Sort | Proof |
|---|---|---|---|
| 143 | Midterm 40, final 40, activities 20 | done as written | W |
| 144 | Admin can add official exams with name, dates, percentage | done as written | W |
| 145 | Teachers add the questions to them | done as written | T exams/permission-matrix |
| 146 | Percentages apply to one subject in one semester, admin edits them | done as written | W |
| 147 | Show the current total | done as written | W: "المجموع: 100%" |
| 148 | Not 100%: release only after a clear warning and a confirmation | done as written | W: W46 at the release |
| 149 | A demo exam has 0%, works like an official one, results after the end, never in grades, clearly labelled | done as written | W: "لا يُحتسب في العلامة"; T grades/facts |
| 150 | After a release, changing percentages needs confirmation, recalculates and is audited | done as written | W: W49, W52, subject_grade_recalculated |
| 151 | Full-marks message and answers PDF only for midterm and final | done as written | W: filters; T ready-results "are never additional or demo exams" |

## Brief: grades

| # | Promise | Sort | Proof |
|---|---|---|---|
| 152 | Points are scaled to the percentage | done as written | W; T grades/percentages |
| 153 | Exam grades are filled automatically at the release | done as written | W |
| 154 | Partial grade clearly labelled, e.g. "34 of 40 so far" | done as written | W: "علامة جزئية: 30 من 40 حتى الآن" |
| 155 | Teachers edit activities before the release | done as written | T grades/activities |
| 156 | After it only with admin confirmation, audited | done as written | T grades/activities 4.11; W: W49 |
| 157 | Admin, or any teacher of the student in that semester, enters the recitation | done as written | T grades/recitations |
| 158 | تسميع الحزب is pass/fail and separate from the 100 points | done as written | W: own line; T recitation-scan.test |
| 159 | Admin chooses the required hizb for each study year | done as written | W: per year and semester |
| 160 | Once at the end of each semester, 2 per year | done as written | T grades/recitations |
| 161 | The pass mark is 60, configurable | done as written | W: changed to 90, W49 to W52 shown |
| 162 | A failed recitation is shown separately, fails nothing and stops no move | done as written | T recitation-scan.test: no code of results or moves reads it |
| 163 | Year 3: 2 juz' (40 pages) in one session, pass or fail | done as written | W: label and two choices |
| 164 | Admin and the student's teachers enter it; admin can change it or move the student anyway | done as written | W: W11; T academics/recitations |
| 165 | Teachers see only their own offerings, admin everything | done as written | W: foreign offering 403 |
| 166 | Every manual grade change is audited | done as written | S: admin_grade_saved, activities_grade_recorded, … |

## Brief: averages

| # | Promise | Sort | Proof |
|---|---|---|---|
| 167 | Subject grade = weighted total | done as written | T unit/grades/subject |
| 168 | Semester grade = average with equal weight | done as written | T averages.test 9.5 |
| 169 | Year grade = 50% + 50% | done as written | T averages.test 9.5 (with 3 and 1 subjects) |
| 170 | Overall = average of the completed years | done as written | T averages.test 9.9 |
| 171 | Students see subject, semester, year and overall grades | done as written | W |
| 172 | Admin sees them for every student | done as written | W |
| 173 | Unfinished semesters and years are partial and not in the overall grade | done as written | W; T averages.test 9.6, 9.9 |
| 174 | The latest result replaces the old one | done as written | T averages.test 9.1, also when it is lower |
| 175 | A subject not redone keeps its grade | done as written | T averages.test 9.4 |
| 176 | The old result stays in the history | done as written | W: "نتائج سابقة" |
| 177 | Full precision, rounded only for display | done as written | T averages.test 5.3 (exact fractions) |
| 178 | "round only for display, to one decimal place" | done differently | T display.test: a grade just below the pass mark or the maximum is never rounded up to it (59.96 reads 59.9, not 60.0) |
| 179 | Recitation is in no average | done as written | T recitation-scan.test; W |

## Brief: publishing results

| # | Promise | Sort | Proof |
|---|---|---|---|
| 180 | The site never sends a message; no WhatsApp API, Telegram, third party | done as written | S: no such package; every fetch goes to the own site or the storage |
| 181 | One message per class per exam with class, subject, exam and names | done as written | W: text read |
| 182 | Full marks = 100% before rounding | done as written | T ready-results "99.99 of 100 does not" |
| 183 | Names without students who left or are deactivated | done differently | T ready-results "did not leave … active account" |
| 184 | One answers PDF per exam with every question and answer, shared by its classes | done as written | W: PDF 200; T ready-results |
| 185 | "النتائج الجاهزة" for phones, filter by class, subject and exam | done as written | W |
| 186 | Nothing before the release | done as written | W: "نتائج هذا الامتحان غير جاهزة", PDF 409 |
| 187 | A later makeup exam does not hide it; the page shows a note | done as written | W: note with the number of students |
| 188 | Preview, "مشاركة في واتساب", "نسخ" | done as written | W |
| 189 | The button opens wa.me with the full message | done as written | W: link decoded and compared |
| 190 | Too long: Web Share API or copy | done as written | W: 28 names, copied with a note |
| 191 | PDF: preview, share, download | done as written | W: "عرض ملف الإجابات", "مشاركة في واتساب", "تحميل" |
| 192 | No file sharing on the device: download and a short instruction | done as written | T e2e ready-results |
| 193 | File name with subject, exam, year | done as written | W: "فحص الهاتف (تجريبي) - امتحان نصفي - 2026-2027.pdf" |
| 194 | Nobody with full marks: the text, and no share button | done as written | W |
| 195 | No sent status, mark or history | done as written | W; S |
| 196 | A later change of a grade or answer renews the message and the PDF | done as written | W: note "تغيّرت علامات بعد ظهور النتائج"; T ready-results 5.2 |
| 197 | Only admin; the server refuses before the release | done as written | W: teacher and student 307 to /403 on both routes |
| 198 | Test on real Android and iPhone devices | missing | Waits for the owner (docs/phone-test.md) |

## Brief: practice exams

| # | Promise | Sort | Proof |
|---|---|---|---|
| 199 | Available at any time | done as written | W |
| 200 | Current or past subject, 5 to 30 questions | done as written | W: 4 and 31 refused, ٣٠ accepted |
| 201 | Random from the bank of the subject | done as written | T practice/create |
| 202 | 50 per student and day | done as written | T practice/create "counts every created one"; default 50 in env.ts |
| 203 | After submitting: score and correct answers, no explanations | done as written | W |
| 204 | Closed in the subject of an open exam: create, open, continue; other subjects open | done as written | W: also after the own submission; T practice/state |
| 205 | Never affects grades | done as written | S |
| 206 | Students report wrong questions, admin reviews and corrects | done as written | W: report sent and seen by admin |
| 207 | Questions and answers of an old practice exam only for 24 hours | more than asked | T practice/answer 4.3; allowed by answer 44, but its reason fell away with answer 48 |
| 208 | An unfinished practice exam ends after 24 hours, one per subject | more than asked | T practice/state |
| 209 | 20 reports per student and day | more than asked | T practice/reports |

## Brief: non-functional

| # | Promise | Sort | Proof |
|---|---|---|---|
| 210 | Permissions on the server for every request | done as written | W: 11 foreign pages and routes; T permission-matrix, permissions |
| 211 | UTC in the database, Asia/Hebron on the page | done as written | W: times of the seed; T calendar.test |
| 212 | Digits 0123; both can be typed | done as written | W: no ٠-٩ in 173 pages; phone and count typed with ٠١٢٣ |
| 213 | Automatic backups | done differently | The scripts and alarms are ready and tested; they start only on the real host |
| 214 | Audit logs for grades, attendance and enrollment | done as written | S: list of actions |
| 215 | Automated tests for permissions, grades and exam timing | done as written | S |
| 216 | Out of scope: payments, public registration, native apps, live video, essay questions | done as written | S: none of them exists (open questions before an exam have no points) |

## Answers 1 to 49 (only what the brief does not already say)

| # | Promise | Sort | Proof |
|---|---|---|---|
| 217 | 1 (an exam question stays out of practice until the release) against 48 (practice can have exam questions) | contradiction | 48 is newer; the site follows 48 |
| 218 | 7 (accepted: AI text) against 4 and 15 (no AI) | contradiction | 4 and 15 win; no AI in the site |
| 219 | 8 (always at most 3 subjects) against 16 (rules only warn) | contradiction | 16 wins; W1 |
| 220 | 33 (no makeup request for a demo exam) against the brief (possible until it ends) | contradiction | The site follows the brief |
| 221 | 33 (24 hours) and 44 (reason of the 24 hours) against 48 | contradiction | see "Practice exams" |
| 222 | 3 Admin and teachers see answers before the end | done as written | W |
| 223 | 9 A student with failed subjects waits for admin | done as written | W |
| 224 | 16 Admin can move a student with a failed recitation | done as written | W |
| 225 | 19 "أُضيف بالخطأ" | done as written | W |
| 226 | 22 No phone numbers for teachers | done as written | W |
| 227 | 23 Old classes keep the old book | done as written | T books/access-students |
| 228 | 27 Release below 100% after a warning | done as written | W |
| 229 | 28 A lecture has only date and times | done as written | W |
| 230 | 31 Only admin sets the dates of percentage exams; teachers questions, points, duration, publish | done as written | W: teacher sees the dates as text and has the duration field |
| 231 | 32 A question written for an exam goes into the bank | done as written | T exams "adds it to the bank and to the exam" |
| 232 | 34 Results stay visible after a later makeup exam | done as written | T exams/release |
| 233 | 35 The new attempt counts if it is started; the old one stays | done as written | T exam-taking; W: W33 |
| 234 | 36 One semester alone gives the year grade, with a note, and counts | done as written | T averages.test 9.8; text "محسوبة من … فقط" |
| 235 | 37 An old failed subject: admin decides | done as written | T situation.test |
| 236 | 38 The semester recitation is only pass or fail | done as written | W |
| 237 | 39 Practice is closed only in the subject of the exam | done as written | W |
| 238 | 40 The time goes on without internet; late answers do not count | done as written | T exam-taking; W: text on the start page |
| 239 | 41 Staff see answers and points of finished students before the release | done as written | T exam-taking |
| 240 | 42 The last line is "بارك الله فيكم" | done as written | W |
| 241 | 43 An open demo exam does not close practice | done as written | W: التفسير open during its demo exam |
| 242 | 45 Link of a running exam; one exam for several classes; questions before the exam only by admin | done as written | W |
| 243 | 47 The approved format, and the other accepted forms | done as written | T unit/question-import |
| 244 | 48 The site does not say which questions are in an exam | done as written | W: page and responses; T practice/secrecy |
| 245 | 48 No entry, list or message about another login during an exam | done as written | S: only login_failed and locks are recorded |
| 246 | 49 Two classes on the same days: warning, and continue | done as written | W: W55 |

## Owner rules (project-manager.md) and steering

| # | Promise | Sort | Proof |
|---|---|---|---|
| 247 | A click on the logo opens the main page | done as written | W |
| 248 | An icon for each section of a dashboard | done as written | W: admin 20 of 20, teacher 5 of 5 |
| 249 | Blue, but not too much | done as written | W |
| 250 | WhatsApp must cost nothing | done as written | S: only a link |
| 251 | No AI: questions are made outside | done as written | S: no such package or host |
| 252 | A user guide in Arabic for admin, teachers and students; deployment guide | done as written | S: docs/user-guide, docs/deployment.md |
| 253 | Full journeys as admin, teacher, student and a repeating student | done as written | S: journey-year, journey-repeat, journey-corrections (not run in this task) |
| 254 | "ask me about hosting" | missing | Waits: docs/owner-review.md part 5 |
| 255 | A phone number never beside any part of an ID number, except for admin | done as written | W: crawl |
| 256 | The HMAC never in logs, answers or reports | done as written | T login.test, account tests |
| 257 | No preview of questions for students before the start | done as written | T exam-taking "holds no question of the exam before the start" |
| 258 | Never tell a student that a practice question is in an exam | done as written | W; T |
| 259 | Secrets only in environment variables, checked with Zod at the start | done as written | S: src/lib/config/env.ts |
| 260 | General rate limit per IP and per user | done as written | S: src/proxy.ts, 1500 per IP and 300 per session a minute |
| 261 | Only PDF for books, only DOCX for questions, sizes checked | done as written | T books/uploads, question-import |
| 262 | Failed logins are logged with time, user and IP | done as written | S: login_failed |
| 263 | Deactivation, grade, attendance, lecture, book, percentage, enrollment, teacher, year result, question and exam changes are logged | done as written | S: list of actions; T audit tests |
| 264 | Question and exam entries have only IDs, never text or answers | done as written | T exam-taking 13.7, practice/reports 8.1 |
| 265 | Continued warnings are logged | done as written | S, see above |

## More than asked: pages, limits and rules without a sentence of the owner

| # | Promise | Sort | Proof |
|---|---|---|---|
| 266 | One session per user: a login on a second device ends the first | more than asked | T login.test "ends the first session of the same user" |
| 267 | Limits: 200 questions per exam, 600 minutes, 10 questions before an exam, 200 lectures and 100 students at once, 5000 questions or 10 MB per Word file, reasons of 500 characters | more than asked | T; W for some |
| 268 | Page "حالة الموقع" with alarms | more than asked | W |
| 269 | A changed result after a final grade waits for a decision of admin | more than asked | W: "نتائج امتحانات بانتظار القرار"; protects a final grade from changing by itself |
| 270 | "احتساب الناقص صفرًا": missing parts must be filled before a release | more than asked | W; the only way to release such a student |
| 271 | Last read page of a book is remembered | more than asked | W |
| 272 | A list of missing attendance and of exams that need attention | more than asked | W |
| 273 | A class, a subject or a year made by mistake cannot be deleted or hidden | more than asked | S: only rename, stop (subject) or new dates; follows "never deleted", but an empty class stays in the lists |
