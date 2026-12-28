# Requirements Document

**Status:** approved, 2026-12-27. The former open points are decided, see "Decisions" at the end.

## Introduction

This specification covers the question bank of each subject (import from Word files, adding, editing, hiding and searching questions) and the exams of each offering: creating them, choosing questions, dates, publishing, corrections, makeup permissions and the moment when results are released.

It builds on `foundation-auth` (sessions, permission checks, audit log, confirmation dialogs, message keys), `academic-structure` (subjects, offerings, enrollments, assignments, warnings), `books-library` and `lectures-attendance`.

**References:** "FA" is `foundation-auth`, "AS" is `academic-structure`, "BL" is `books-library` and "LA" is `lectures-attendance`, each with the criterion number. W1 to W26 are the warnings of AS 1.2 and LA 1.2. A number without letters is in this document.

**Not in this spec**

- Answer explanations, page numbers of the book, essay questions, and questions with images or tables.
- Creating questions with AI, and exporting or printing the bank or an exam.
- Different questions for each student. All students of an exam get the same questions.

**Owned by other specs**

| Spec | Owns | Gets from this spec |
|------|------|---------------------|
| 7 `exam-taking` | The student's exam list and exam screen, starting, timer, autosave, submitting, which attempt a makeup student may start, the student's view of the own answers after the release. Its pages show the request button and state of 11.6 and 11.8 | Published exams with dates, duration, shuffling, questions and points; makeup permissions (Requirement 11); the lock (10.1, 10.2); the release moment (12.1) |
| 8 `grades` | Points and grades of students, activities, changing percentages after an exam was created, the total of 100%, zero for no submission, recalculation after a correction, release of the subject grade | The first percentage of each exam (7.1 to 7.3), the points of each question, corrections (10.4, 10.5), cancelled exams (10.9), the release moment (12.1) |
| 9 `results-publishing` | The full-marks message and the answers PDF | The exam type (7.4), questions with the current correct answers, the release moment (12.1) |
| 10 `practice-exams` | Practice exams, their daily limit, and reports of wrong questions | The questions allowed in practice (12.6), and editing of a reported question (Requirement 4) |

## Glossary

| Term | Arabic in the UI | Definition |
|------|------------------|------------|
| Question bank | بنك الأسئلة | All questions of one subject |
| Version | - | The text, options, correct answer and difficulty of a question between two edits |
| Hidden question | سؤال مخفي | A question that nobody can add to an exam and that practice exams do not use |
| Import | استيراد من Word | Adding many questions from one .docx file |
| Exam with a percentage | - | The midterm, the final, or an additional exam added by admin |
| Demo exam | امتحان تجريبي | An exam with 0%. It never affects grades. It is not a practice exam (اختبار تدريبي, spec 10) |
| Content of an exam | - | Its questions with their texts, options, correct answers, points and order, and the two shuffling settings |
| First start | - | The moment when the first student starts the exam, also in a makeup exam |
| Makeup exam | امتحان تعويضي | A permission for one student to take an exam in another period |
| Released | ظهرت النتائج | Students may see the results and correct answers of the exam (12.1) |
| Offering, enrollment, assignment, ended early | see `academic-structure` | Same meaning as in that spec |

## Requirements

### Requirement 1: Warnings for Exams

**User Story:** As an admin, I need a warning when a change to an exam can harm students, and the choice to continue, so that I notice mistakes but am never blocked.

#### Acceptance Criteria

1.1 WHEN an admin action meets a situation of the table in 1.2, THE system SHALL show the warning with the dialog and rules of AS 1.1, AS 1.3 to AS 1.10 and AS 1.12

1.2 THE system SHALL use these warnings and texts:

| Code | Situation | Text |
|------|-----------|------|
| W27 | The start or end of an exam is outside the dates of its semester | موعد الامتحان خارج تواريخ الفصل الدراسي: [date]. |
| W28 | The content changes after the first start | بدأ طلاب هذا الامتحان، وسيشملهم هذا التغيير. من أرسل إجاباته لن يستطيع الإجابة مرة أخرى. |
| W29 | The dates or duration of an exam or a makeup exam change after a student started it | بدأ طلاب هذا الامتحان، وقد يتغير الوقت المتاح لهم. |
| W30 | A makeup exam is given, or a date changes, after the results were released | ظهرت نتائج هذا الامتحان وإجاباته للطلاب، ولن تُخفى مرة أخرى. قد يعرف الطالب الإجابات. |
| W31 | An exam is cancelled after the first start | بدأ طلاب هذا الامتحان. بعد إلغائه لن يُحتسب ولن تظهر نتيجته لهم. |
| W32 | A makeup exam does not end before the next semester starts | لا ينتهي الامتحان التعويضي قبل بداية الفصل التالي: [date]. |
| W33 | A makeup exam is given to a student who already started the exam | بدأ الطالب هذا الامتحان من قبل. إذا بدأ الامتحان التعويضي فستُحتسب محاولته الجديدة فقط. |
| W34 | A makeup exam is given to a student whose enrollment ended early | لم يعد الطالب مسجلًا في هذا المقرر. |
| W35 | The content changes after the results were released | ظهرت نتائج هذا الامتحان للطلاب، وقد تتغير علاماتهم. |
| W36 | A makeup exam is withdrawn after the student started it | بدأ الطالب الامتحان التعويضي. بعد سحبه لن تُحتسب محاولته فيه. |

1.3 WHEN an action of a teacher meets a situation of 1.2, THE system SHALL change nothing and show the text of the warning followed by "هذا الإجراء للإدارة فقط", without a way to continue

### Requirement 2: Question Bank Pages

**User Story:** As an admin or teacher, I need to find questions quickly in a large bank so that I can check them and use them in exams.

#### Acceptance Criteria

2.1 THE system SHALL give every subject exactly one question bank, also a stopped subject, and SHALL NOT change it when the subject gets a new book

2.2 THE system SHALL provide an admin page "بنك الأسئلة", linked from the admin dashboard, that lists all subjects with the number of questions that are not hidden for each difficulty

2.3 THE system SHALL show a teacher the banks of the subjects in which the teacher has an open assignment, linked from the teacher dashboard and the offering, with all questions, whoever added them

2.4 THE bank SHALL show for each question the text, the four options, the correct answer, the difficulty and the word "مخفي" if it is hidden, newest first, in pages of 20

2.5 THE search SHALL find words in the text and options, and ignore tashkeel, tatweel, extra spaces, the forms of hamza (أ إ آ ا, also ؤ as و and ئ as ي), the difference between ى and ي and between ة and ه, and the difference between 0123 and ٠١٢٣

2.6 THE bank SHALL offer filters by difficulty, visible or hidden, used or not used in an exam that the user may open, and "أسئلة أضفتها"

2.7 THE system SHALL show "سبق استخدامه" in the bank beside a question that is in an exam, and on an exam page beside a question that is also in another exam: to admin and the teachers of that offering with the exam and its semester, and to other teachers without details and only after that exam was released

2.8 WHEN a bank is empty, THE page SHALL show "لا توجد أسئلة في هذا البنك"; WHEN a search or filter finds nothing, it SHALL show "لا توجد نتائج"

2.9 WHEN a bank has 5,000 questions, THE system SHALL answer a search within 2 seconds, measured on the server

### Requirement 3: Adding a Question

**User Story:** As a teacher, I need to write my own question exactly as it should appear so that Quran and hadith texts stay correct.

#### Acceptance Criteria

3.1 THE system SHALL store for each question a text, exactly four options, exactly one correct option and one difficulty (سهل, متوسط or صعب)

3.2 WHEN the user chooses "إضافة سؤال" in a bank, THE system SHALL show a form with متوسط already chosen and no correct answer chosen

3.3 WHEN a value is wrong, THE system SHALL save nothing, keep the entered values and show the matching error:

| Problem | Text |
|---------|------|
| No text | نص السؤال مطلوب |
| An option is empty | الخيارات الأربعة مطلوبة |
| No correct answer chosen | اختر الإجابة الصحيحة |
| Two options are identical | يوجد خياران متطابقان |
| The text has more than 2,000 characters, or an option more than 500 | النص أطول من الحد المسموح |

3.4 THE system SHALL treat options that differ only in tashkeel as different options

3.5 THE system SHALL save and show the text and options exactly as entered, character by character, including tashkeel and its order, Quran marks, digits, punctuation and line breaks; it SHALL remove only spaces and empty lines at the beginning and end

3.6 THE system SHALL show tashkeel, Quran marks, ﴿ ﴾ and ﷺ without missing or replaced characters on every page that shows a question, and show entered code such as `<b>` as plain text

3.7 WHEN the bank already has a question with the same text and the same four options, in any order and ignoring only extra spaces and invisible characters, THE system SHALL reject the new one with error message "هذا السؤال موجود في البنك" and show the existing question, also when it is hidden and when two requests arrive at the same time

3.8 WHEN 3.7 does not apply and the bank has a question with the same text, ignoring tashkeel, tatweel, spaces and the forms of hamza, THE system SHALL show it with the text "يوجد سؤال مشابه في البنك" and save the new question only after the user, admin or teacher, chooses "إضافة السؤال"

3.9 WHEN a question or exam form cannot be saved because of the connection, THE page SHALL keep the entered values and show "تعذّر الحفظ. تحقق من الاتصال وحاول مرة أخرى"

### Requirement 4: Editing and Hiding Questions

**User Story:** As an admin or teacher, I need to correct or hide a question without changing past exams so that the bank gets better and history stays true.

#### Acceptance Criteria

4.1 THE system SHALL allow admin, and the teachers of 2.3, to edit every question of the bank, with the checks of 3.3 to 3.8

4.2 WHEN a question is edited, THE system SHALL keep the earlier versions and show admin each version with who saved it and when

4.3 WHEN a question is edited in the bank, THE system SHALL NOT change any exam that contains it

4.4 WHEN the edited question is in exams, THE system SHALL show after saving "لم يتغير السؤال في هذه الامتحانات" with the exams that the user may open and a link to each, where 8.9 or 10.4 applies

4.5 THE system SHALL allow admin to hide every question with "إخفاء السؤال" and show it again with "إظهار السؤال", and a teacher of 2.3 to do so only with questions that the same teacher added, all after confirmation

4.6 WHEN a question is hidden, THE system SHALL keep it in the exams that already contain it, with the words "مخفي في البنك" beside it

4.7 THE system SHALL never delete a question or a version, and SHALL refuse deletion in the database

4.8 WHEN another person saved the question after the form was opened, THE system SHALL save nothing, show the message of AS 20.10 with the version now saved, and keep the entered values on the page

### Requirement 5: Format of the Word File

**User Story:** As an admin, I need the site to read my Word files as people really write them, and to tell me what it cannot read, so that no question is changed or lost silently.

#### Acceptance Criteria

5.1 THE system SHALL read questions in this format, and show this example on the import page:

```text
ما حكم النية في الوضوء عند جمهور الفقهاء؟
أ) سنة
ب) فرض
ج) مكروهة
د) مباحة
الإجابة: ب
الصعوبة: سهل
```

5.2 THE system SHALL also accept these forms:

| Part | Accepted |
|------|----------|
| Option | The letter أ (or ا), ب, ج or د, followed by `)` `.` `-` or `:`, or written `(أ)`, with or without spaces |
| Answer line | الإجابة or الإجابة الصحيحة, also with ا instead of إ and ه instead of ة, followed by `:` or `-` and the letter, with or without a bracket |
| Difficulty line | الصعوبة followed by `:` or `-` and سهل, متوسط or صعب, or سهلة, متوسطة or صعبة; before or after the answer line |
| Line | A paragraph, or a line break inside a paragraph |

5.3 THE system SHALL ignore tashkeel, tatweel and invisible direction characters when it recognizes the parts of 5.2, and SHALL NOT remove them from the text of the question or options

5.4 WHEN the difficulty line is missing or has no value, THE system SHALL use متوسط

5.5 THE system SHALL remove a question number at the beginning of the text, typed in 0123 or ٠١٢٣ and followed by `.` `)` `-` or `:`, for example "12." or "س٣:", or added by the automatic numbering of Word

5.6 WHEN the options have automatic Arabic letters from Word instead of typed letters, THE system SHALL read them as أ, ب, ج, د in their order

5.7 THE system SHALL take all lines before the first option as the text of the question, and a line directly after an option, which is no other part of 5.2, as the next line of that option

5.8 THE system SHALL start a new question at the first text or option after an answer or difficulty line, also without an empty line, and at a text that follows an empty line after an option

5.9 THE system SHALL ignore empty lines between the text and the options, between options, and before the answer and difficulty lines

5.10 WHEN a text is followed by an empty line and then by another text, not by an option, THE system SHALL show it in its place as "نص لا يتبع أي سؤال", not import it, and mark the next question with a note (5.12)

5.11 THE system SHALL mark a question with an error, and not let admin import it, in these cases:

| Problem | Text |
|---------|------|
| No text before the options | نص السؤال غير موجود |
| Fewer or more than 4 options, or other letters | يجب أن يكون للسؤال 4 خيارات: أ، ب، ج، د |
| A letter is used twice | الحرف [letter] مكرر |
| An option has no text | الخيار [letter] فارغ |
| Two options are identical (3.4) | يوجد خياران متطابقان |
| No answer line, or one without a value | الإجابة غير موجودة |
| The answer is not exactly one of the four letters | الإجابة يجب أن تكون حرفًا واحدًا: أ أو ب أو ج أو د |
| Several answer lines | للسؤال أكثر من سطر إجابة |
| Another word in the difficulty line | الصعوبة يجب أن تكون: سهل أو متوسط أو صعب |
| Too long (3.3) | النص أطول من الحد المسموح |
| A table, image, text box or equation inside or directly beside the question | يوجد جدول أو صورة أو معادلة، ولا يمكن استيرادها |
| Characters that cannot be read without their Word font, for example in some Quran fonts | توجد رموز لا يمكن قراءتها خارج Word |
| The same question is in the bank (3.7), also as an earlier version | موجود في البنك, or موجود في البنك ومخفي |
| The same question is earlier in the file, without another error | مكرر في الملف |

5.12 THE system SHALL mark a question with a note, and still let admin import it, in these cases:

| Situation | Text |
|-----------|------|
| A similar question is in the bank or earlier in the file (3.8) | يشبه سؤالًا آخر |
| Words are underlined or highlighted | لن يظهر الخط تحت الكلمات أو لونها |
| 5.10 applies to the text before it, or the question has a footnote | يوجد نص قريب من السؤال لن يُستورد |
| A line of the text, not the first one, begins with a question number (5.5), or an option has more than one line. Such a line can be a title, a source or an explanation (added on 2026-12-27, new text for the owner's review) | راجع النص: قد يكون فيه سطر ليس من السؤال |

5.13 THE system SHALL read the text of tracked changes as if all of them were accepted, and ignore comments, headers, footers and page numbers

### Requirement 6: Importing Questions

**User Story:** As an admin, I need to see all questions of a file before they are saved so that only correct questions enter the bank, also when I repeat an import by mistake.

#### Acceptance Criteria

6.1 WHEN admin chooses "استيراد من Word" in the bank of a subject, THE system SHALL let admin select one .docx file, and show the name of the subject on every step

6.2 THE system SHALL check the file on the server, whatever its name, and reject it in these cases without saving anything:

| Problem | Text |
|---------|------|
| Not a .docx file, also .doc and .docm | الملف ليس بصيغة Word (.docx) |
| Larger than 10 MB, or unusually large when unpacked | حجم الملف أكبر من الحد المسموح (10 ميغابايت) |
| Protected with a password | The text of BL 3.5 |
| Damaged | The text of BL 3.4 |
| No question found | لم نجد أسئلة في هذا الملف. تحقق من تنسيق الأسئلة |
| More than 5,000 questions | الحد الأقصى 5000 سؤال في الملف الواحد |

6.3 THE system SHALL NOT run anything from the file or load anything that the file links to

6.4 THE system SHALL show a preview of all questions in the order of the file, before saving, in pages of 20, each with its number in the file, text, options, correct answer, difficulty, errors and notes

6.5 THE preview SHALL show the totals "صالحة: [count]، فيها أخطاء: [count]، مكررة: [count]، عليها ملاحظات: [count]" and a filter for each of them

6.6 THE preview SHALL select every question without an error, except similar ones (5.12), and let admin change the selection of every question without an error

6.7 WHEN admin chooses "استيراد الأسئلة المختارة" and confirms, THE system SHALL save all selected questions or none of them, and show "تم استيراد الأسئلة. عددها: [count]"

6.8 WHEN the file has questions with errors, THE preview SHALL show "صحّح هذه الأسئلة في ملف Word وارفعه مرة أخرى. الأسئلة المستوردة لن تتكرر"

6.9 WHEN a selected question entered the bank after the preview was opened, THE system SHALL save the others and show "أسئلة لم تُستورد لأنها أصبحت موجودة في البنك. عددها: [count]"

6.10 WHEN the same file was imported before into this bank, THE preview SHALL show "استُورد هذا الملف من قبل بتاريخ [date]"; WHEN all its questions are in the bank, it SHALL show "كل أسئلة هذا الملف موجودة في البنك" and no import button

6.11 WHEN a file has 5,000 questions, THE system SHALL show the preview, and later save the questions, within 30 seconds each, measured on the server

6.12 WHEN admin leaves the preview without confirming, THE system SHALL change nothing in the bank and delete the data of the preview within 24 hours; it SHALL NOT keep the Word file after an import

6.13 THE bank SHALL list its imports with file name, date, admin and number of questions, and let admin hide all questions of one import with "إخفاء أسئلة هذا الاستيراد" after confirmation, for example after an import into the wrong subject

### Requirement 7: Exams of an Offering

**User Story:** As an admin or teacher, I need the midterm and final to be there from the start, and to add other exams, so that every offering has the exams it needs.

#### Acceptance Criteria

7.1 WHEN an offering is created, THE system SHALL create in the same change one midterm with 40% and one final with 40%, both as drafts without dates and questions; offerings from before this spec SHALL get them too

7.2 WHEN admin chooses "إضافة امتحان" on an offering, THE system SHALL ask for a name and a percentage above 0 and up to 100, with at most 2 decimals, and create a draft

7.3 WHEN admin or a teacher of the offering chooses "إضافة امتحان تجريبي", THE system SHALL ask for a name and create a draft with 0%

7.4 THE system SHALL show the type of every exam as text wherever the exam appears: "امتحان نصفي", "امتحان نهائي", "امتحان إضافي" or "امتحان تجريبي"

7.5 WHEN the name is empty, THE system SHALL reject the request with error message "اسم الامتحان مطلوب"; WHEN another exam of the offering that is not cancelled has the same name, with "يوجد امتحان بهذا الاسم في هذا المقرر"; WHEN the percentage is wrong, with "النسبة يجب أن تكون أكبر من 0 ولا تزيد على 100"

7.6 THE system SHALL NOT change the type of an exam after it was created, and SHALL allow a new name only for additional and demo exams

7.7 THE system SHALL use one exam and one link for all classes of the offering, with the same questions and dates, take the class of each student from the saved enrollment and never ask for it, and separate exams for different offerings of the same subject

### Requirement 8: Questions of an Exam

**User Story:** As a teacher, I need to choose questions by hand or at random and give them points so that I can prepare an exam quickly.

#### Acceptance Criteria

8.1 WHEN the user chooses "اختيار من البنك", THE system SHALL show the bank of the subject with the search and filters of Requirement 2, without hidden questions, mark those already in the exam with "موجود في الامتحان", and keep the selection while the user searches, filters and changes pages

8.2 WHEN the user chooses "اختيار عشوائي", THE system SHALL ask for the number of easy, medium and hard questions, pick them at random from the questions that are not hidden and not in the exam, and show them before they are added

8.3 THE random selection SHALL by default leave out questions that are in another exam of the same offering, and let the user include them

8.4 WHEN the bank does not have enough questions, THE system SHALL add nothing and show "لا توجد أسئلة كافية. المتاح: سهل [count]، متوسط [count]، صعب [count]"; WHEN no number is entered, it SHALL show "أدخل عدد الأسئلة"

8.5 WHEN the user writes a new question in an exam, THE system SHALL add it to the bank (Requirement 3) and to the exam in one change

8.6 WHEN the user chooses "إضافة أسئلة من امتحان آخر", THE system SHALL offer the exams of the same subject that the user may open, and add their questions with their points, without those that are hidden or already in this exam

8.7 THE system SHALL give each added question 1 point, except in 8.6, and let the user change the points of one question or of all; WHEN the points are not above 0 and up to 100, with at most 2 decimals, it SHALL reject them with error message "النقاط يجب أن تكون أكبر من 0 ولا تزيد على 100"

8.8 THE exam page SHALL show the questions in their order with correct answer and points, the number of questions and the total points, and let the user move a question up or down and remove it; removing it SHALL NOT change the bank

8.9 THE exam SHALL keep the version of a question from the moment it was added; WHEN the bank has a newer version and no student has started, THE page SHALL show "تغيّر هذا السؤال في البنك" and the button "تحديث السؤال"

8.10 WHEN the user edits a question on the page of an exam that no student has started, THE system SHALL save the new version in the bank (Requirement 4) and use it in this exam

8.11 THE system SHALL refuse the same question twice in one exam, also when two requests arrive at the same time, and more than 200 questions, with error message "الحد الأقصى 200 سؤال في الامتحان"

8.12 WHEN two people add, or remove, different questions of one exam at the same time, THE system SHALL keep both changes; WHEN they change the same question, the order or the same setting, THE system SHALL apply AS 20.10 to the second one

### Requirement 9: Dates, Publishing and States

**User Story:** As an admin or teacher, I need to publish an exam only when it is complete so that students get the right exam at the right time.

#### Acceptance Criteria

9.1 THE system SHALL store for each exam a start and an end, both with date and time, a duration in minutes, and the settings "خلط ترتيب الأسئلة" and "خلط ترتيب الخيارات", both off at first; LA 2.2 SHALL apply to the times

9.2 THE system SHALL allow only admin to set the start and end of an exam with a percentage; admin and the teachers of the offering SHALL set everything else of these exams, and everything of demo exams

9.3 WHEN the dates or duration are wrong, THE system SHALL reject them with the matching error:

| Problem | Text |
|---------|------|
| The end is not after the start | نهاية الامتحان يجب أن تكون بعد بدايته |
| The new end has already passed | موعد نهاية الامتحان مضى |
| The duration is not a whole number from 1 to 600 | المدة يجب أن تكون بين 1 و600 دقيقة |
| The duration is longer than the time between start and end | مدة الامتحان أطول من الفترة بين بدايته ونهايته |

9.4 WHEN the user sets a start or end outside the semester of the offering, THE system SHALL show warning W27 (an end at 00:00 belongs to the day before); WHEN the semester changes later, LA 4.11 SHALL apply to exams

9.5 WHEN admin or a teacher of the offering chooses "نشر الامتحان", THE system SHALL show the name, classes, dates, duration, number of questions and total points, and publish after confirmation; WHEN the start has passed, the dialog SHALL also say "سيبدأ الامتحان فورًا"

9.6 WHEN the dates, the duration or all questions are missing, THE system SHALL NOT publish the exam and SHALL show "لا يمكن نشر الامتحان. ينقصه: [list]"; WHEN its end has passed, it SHALL refuse with "موعد نهاية الامتحان مضى"; it SHALL refuse with the first text a change that would leave a published exam without one of them

9.7 THE system SHALL NOT show a draft to students in any response, and no student SHALL be able to start it, also after its start time

9.8 THE system SHALL allow admin and the teachers of the offering to return a published exam to a draft with "إرجاع إلى مسودة" until the first start, and afterwards refuse with error message "بدأ طلاب هذا الامتحان، فلا يمكن إرجاعه إلى مسودة"

9.9 THE system SHALL show one state for each exam, the first one that applies:

| Situation | State |
|-----------|-------|
| Cancelled | ملغى |
| Not published | مسودة |
| Released (12.1), also with a later end | ظهرت النتائج |
| The start has not come | منشور |
| The end has not come | جارٍ |
| None of the above | انتهى |

9.10 WHEN the user chooses "معاينة", THE system SHALL show the exam as students will see it, without correct answers and without creating an attempt

### Requirement 10: Lock, Corrections and Cancelling

**User Story:** As an admin, I need a running or finished exam to be safe from changes, and still be able to correct a wrong question, so that all students are treated fairly.

#### Acceptance Criteria

10.1 WHEN the first start happens, THE system SHALL lock the content of the exam: teachers can no longer change it (1.3), and admin gets warning W28, and also W35 when the exam is released

10.2 WHEN a change of the content and the first start arrive at the same time, THE system SHALL either save the whole change before the start or treat it as a change after the start

10.3 THE system SHALL decide 10.1 on the server at the moment of saving, also when the page was opened before the first start

10.4 WHEN admin chooses "تصحيح السؤال" in a locked exam, THE system SHALL let admin correct the text, the options or the correct answer in this exam, and offer "صحّح السؤال في بنك الأسئلة أيضًا", already selected only when the bank still has the version of this exam

10.5 WHEN admin removes a question from a locked exam, THE system SHALL take it out of the exam and its total points for all students, keep it with the students' answers visible to admin, and let admin return it with "تراجع"; WHEN a change of 10.4, 10.5 or 10.8 affects grades that students see, THE dialog SHALL also show the warnings of `grades` 7.4

10.6 THE system SHALL NOT delete or change an answer of a student because of a correction, and SHALL keep each answer connected to the option that the student chose, not to its letter or place

10.7 WHEN admin changes the dates or duration after the first start, THE system SHALL show warning W29, and refuse a start that has not come yet with error message "بدأ طلاب هذا الامتحان، فلا يمكن نقل بدايته إلى موعد لم يأتِ بعد"

10.8 THE system SHALL allow admin to cancel every exam with "إلغاء الامتحان", and the teachers of the offering to cancel a demo exam before the first start, after confirmation; after the first start it SHALL show warning W31

10.9 WHILE an exam is cancelled, THE system SHALL hide it and its makeup exams from students, except the text of `exam-taking` 8.7 on an open exam page and the text of `practice-exams` 2.5 during a running attempt, refuse changes to it, ask for no decision on its requests, and keep showing it to admin and the teachers of the offering

10.10 WHEN admin chooses "تراجع" on a cancelled exam and confirms, THE system SHALL restore it as a draft, or as published when a student had started it, after the name check of 7.5

10.11 THE system SHALL never delete an exam or its questions, and SHALL refuse deletion in the database

10.12 THE system SHALL have one single check for "a student started this exam or makeup exam", from the attempts of `exam-taking`

### Requirement 11: Makeup Exams

**User Story:** As a student who missed an exam for a good reason, I need to ask for a makeup exam, and as an admin I need to decide, so that the student gets a fair chance.

#### Acceptance Criteria

11.1 THE system SHALL give a makeup exam the same questions, points, duration and shuffling as its exam, and an own start and end for the student

11.2 THE system SHALL allow only admin to give a makeup exam, for a published exam, to one or several students in one action, with the checks of 9.3 and, for a student who never had an enrollment in the offering, or only one marked "أُضيف بالخطأ", the error message "الطالب ليس مسجلًا في هذا المقرر"

11.3 WHEN a makeup exam meets a situation of W30 or W32 to W34, or the student is deactivated (W9), THE system SHALL show the matching warnings

11.4 THE system SHALL use for W32 semester 2 as the next semester after semester 1, and semester 1 of the next academic year after semester 2; WHEN that academic year does not exist yet, it SHALL NOT show W32

11.5 WHEN the student already has a makeup exam of this exam that has not ended, THE system SHALL refuse another one with error message "للطالب امتحان تعويضي لم ينتهِ بعد"

11.6 THE system SHALL let a student whose enrollment did not end early send a request "طلب امتحان تعويضي" with a reason of up to 500 characters, from the publishing of the exam until 24 hours after its end, or until the end of a demo exam; an empty reason SHALL get the message of AS 11.2

11.7 WHEN the request is saved, THE system SHALL show "تم إرسال الطلب"; WHEN the time of 11.6 is over, it SHALL refuse with "انتهت مهلة طلب الامتحان التعويضي"; WHEN the student already sent a request for this exam, with "أرسلت طلبًا لهذا الامتحان من قبل"

11.8 THE system SHALL show the student the state of the own request: "قيد المراجعة", "مقبول" with the start and end, or "مرفوض" with the note of admin if there is one; WHEN admin withdrew the makeup exam of an accepted request, it SHALL show "سُحب الامتحان التعويضي"

11.9 THE system SHALL provide an admin page "طلبات الامتحانات التعويضية" with the undecided requests first, oldest first, then the decided ones, the latest decision first, each with student, class, exam, reason, and whether the student started the exam; it SHALL show their number on the admin dashboard, and "لا توجد طلبات" when the list is empty

11.10 WHEN admin accepts a request, THE system SHALL ask for the start and end and create the makeup exam (11.2 to 11.5) in the same change; a makeup exam given without opening the request SHALL also accept it; WHEN admin rejects it, THE system SHALL allow an optional note to the student

11.11 THE system SHALL show the reason and the note only to admin and that student; teachers of the offering SHALL see only the names, classes and dates of students with a makeup exam

11.12 THE system SHALL allow admin to change the dates of a makeup exam, with W29 after the student started, and to withdraw it ("سحب الامتحان التعويضي") after confirmation, with W36 after the student started

11.13 WHEN the dates of the exam change, THE system SHALL NOT change its makeup exams

### Requirement 12: Release of Results and Secrecy

**User Story:** As the academy, we need questions and answers to stay secret until every student has finished so that each exam is fair.

#### Acceptance Criteria

12.1 THE system SHALL release an exam at the first moment when all of these are true: it is published and not cancelled; its end has passed, for exams with a percentage by at least 24 hours; every makeup exam that was not withdrawn has ended; no request of 11.6 is undecided. From then on it SHALL stay released, except WHILE it is cancelled or a draft; an exam that became a draft again (9.8, or restored after a cancellation) SHALL be released again only when all of these are true after it was published again

12.2 THE system SHALL decide 12.1 by the server time of each request, for all students at the same moment, without an action by admin, and with one single check that specs 7 to 10 also use

12.3 WHEN admin gives a makeup exam or changes a date after the release, THE system SHALL show warning W30 and keep the results and correct answers visible to the other students; the student with the makeup exam SHALL see them, and get the new result, only after the own makeup exam has ended or was withdrawn; a later end of the exam SHALL NOT let any student start it after the release, only a makeup exam does

12.4 UNTIL an exam is released, THE exam page SHALL show admin and the teachers of the offering "تظهر النتائج للطلاب بتاريخ [date] في [time]", or "النتائج متوقفة حتى يُبت في طلبات الامتحانات التعويضية. عددها: [count]" while a request is undecided

12.5 THE system SHALL NOT send a student any question of an exam before the student starts it (the questions of Requirement 16 are not questions of the exam), or, before the exam is released and visible to this student (12.3), the correct answers, the difficulty or whether an answer is right; this SHALL apply to pages, actions, routes, error messages, file names and addresses

12.6 THE system SHALL leave every hidden question out of new practice exams, and no other question: a practice exam MAY contain questions of a draft, a published or a demo exam (owner, 2026-12-27). 12.5 applies to the exam, not to practice exams; no response of a practice exam SHALL say that a question is in an exam

12.7 THE system SHALL NOT write question texts, options or correct answers in application logs or audit entries

12.8 WHEN a user has logged out, THE system SHALL NOT show a page of the bank or an exam in that browser, including with the back button

### Requirement 13: Exam Pages

**User Story:** As an admin or teacher, I need to see all exams and what they are missing so that no exam is forgotten.

#### Acceptance Criteria

13.1 THE system SHALL provide an admin page "الامتحانات", linked from the admin dashboard, with the exams of the current semester by default and filters by academic year, semester, class, subject, type and state

13.2 THE page SHALL provide the filter "تحتاج إلى متابعة" with the exams with a percentage that are drafts and have no dates, or whose start is at most 7 days away or has passed, and show their number on the admin dashboard; it SHALL leave out a draft WHILE its offering has students and each of them has a released subject grade (`grades` 6.3), because an exam on paper leaves its draft; an enrollment that ended early or is marked "أُضيف بالخطأ" SHALL NOT count here

13.3 THE system SHALL provide a page "الامتحانات", linked from the teacher dashboard, with the exams of all offerings in which the teacher has an open assignment, and the same filters by subject, type and state

13.4 THE pages SHALL show for each exam its name, type, subject, classes, state, start, end, duration and number of questions, and, in one line, what is missing for publishing; a list SHALL NOT show a row for a start, end or duration that is not set yet

13.5 THE offering page of admin (AS 18.4) and of the teacher (AS 19.3) SHALL show the exams of the offering

13.6 THE system SHALL show lists in pages of 20, and "لا توجد امتحانات" when a list is empty

13.7 WHEN admin opens a bank, question or exam that does not exist, THE system SHALL show the message of AS 18.11

13.8 THE system SHALL apply AS 18.9 to all pages of this spec, and show difficulty, state and correct answer as text, not only as a color

13.9 WHERE the window is at least 64rem wide, THE pages of 13.1 and 13.3 SHALL show the exams as a table with the columns subject, class, type, start, end, state and what is missing, where the type is the link to the exam; on a smaller window they SHALL show the cards of 13.4. The exams, their order, the filters and the pages SHALL be the same in both, and a teacher SHALL see only the exams of 13.3

### Requirement 14: Permissions

**User Story:** As the academy, we need every request checked on the server so that nobody sees or changes questions and exams without permission.

#### Acceptance Criteria

14.1 THE system SHALL allow each action only to these roles:

| Action | Admin | Teacher | Student |
|--------|-------|---------|---------|
| See, add and edit questions of a bank | Yes | With an open assignment in the subject | No |
| Hide a question or show it again | Yes | Own questions (4.5) | No |
| Import, list of imports, hide an import | Yes | No | No |
| Add an exam with a percentage, set its dates | Yes | No | No |
| Choose questions, points, duration and shuffling, publish, preview, return to draft | Yes | With an open assignment to the offering, until the first start | No |
| Add, date and cancel a demo exam | Yes | The same | No |
| Correct a locked exam, cancel an exam with a percentage, restore an exam | Yes | No | No |
| Change the questions before the exam (Requirement 16) | Yes | See them | No |
| Give, change and withdraw makeup exams, decide requests | Yes | No | No |
| Request a makeup exam | No | No | Own exams (11.6) |

14.2 WHEN a user calls an action that 14.1 does not allow, THE system SHALL change nothing and return the error message of AS 20.2; only a teacher with an open assignment to the offering SHALL get the texts of 1.3 instead

14.3 WHEN a teacher requests a bank or exam that is not theirs, or a student requests a page of the bank or of exam management, or either opens an admin page of this spec, THE system SHALL return no data and show the message of AS 20.4; an ID that does not exist SHALL get the same answer

14.4 WHEN admin ends a teacher's assignment, THE system SHALL refuse that teacher's next request for the exams of the offering, and for the bank when the teacher has no other open assignment in the subject; the teacher's questions and exams SHALL stay

14.5 THE system SHALL let a teacher with an open assignment to an offering of a past semester see its exams and the bank

14.6 WHEN a visitor without a valid session opens a page or calls an action of this spec, THE system SHALL apply AS 20.3

14.7 THE system SHALL take the identity of the user from the session (AS 20.8), and send to the browser only the data that the page of that role shows

### Requirement 15: Audit and Safe Changes

**User Story:** As an admin, I need a record of every change to questions and exams so that I can answer questions about them later.

#### Acceptance Criteria

15.1 WHEN a change of this spec is saved, THE system SHALL record an audit log entry in the same transaction (FA 14.16), with one of these actions, and save no part of the change when the entry cannot be saved:

| Change | Action |
|--------|--------|
| Question added, edited | `question_created`, `question_updated` |
| Question hidden, shown again | `question_hidden`, `question_shown` |
| File imported (one entry), questions of an import hidden (one entry) | `questions_imported`, `questions_import_hidden` |
| Exam created | `exam_created` |
| Name, dates, duration or shuffling changed | `exam_updated` |
| Questions added, removed, updated, moved or given other points before the first start | `exam_questions_changed` |
| Question corrected, removed, added, returned or given other points after the first start | `exam_corrected` |
| Exam published, returned to draft | `exam_published`, `exam_unpublished` |
| Exam cancelled, restored | `exam_cancelled`, `exam_restored` |
| Makeup exam requested, request rejected | `makeup_requested`, `makeup_rejected` |
| Makeup exam given (also by accepting a request), changed, withdrawn | `makeup_granted`, `makeup_updated`, `makeup_withdrawn` |

15.2 THE system SHALL include in each entry the subject or offering, the IDs of the questions or exam, the old and new values within the limits of 12.7, and the confirmed warnings (AS 1.9); for makeup exams also the student, without the reason and note

15.3 WHEN a saved value is the same as before, THE system SHALL create no version and no audit entry

15.4 THE system SHALL change data of this spec only through a submitted request; opening a page SHALL never change data

15.5 WHEN the same request is submitted twice, or the data changed after the page was opened, THE system SHALL apply AS 20.9 and AS 20.10, except where 6.9 and 8.12 say otherwise

15.6 THE development seed SHALL add generated questions of all difficulties, one hidden question, exams in every state of 9.9 and one undecided makeup request, and SHALL NOT include real questions of the academy

### Requirement 16: Questions before the Exam

**User Story:** As an admin, I need to ask students something before the exam starts, for example to accept the terms, so that nobody starts without it.

#### Acceptance Criteria

16.1 THE system SHALL let only admin add, edit, order and remove "أسئلة قبل الامتحان" for every exam, also a demo exam; the teachers of the offering SHALL see these questions but not change them

16.2 THE system SHALL offer two types: "سؤال مفتوح", which the student answers with a text, and "مربعات اختيار", which has 1 to 10 boxes with a text each, for example one box "قرأت الشروط وأوافق عليها"

16.3 THE system SHALL let admin mark each question as "مطلوب"; a required open question needs a text that is not only spaces, a required question with one box needs this box, and one with several boxes needs at least one of them

16.4 WHEN a value is wrong, THE system SHALL save nothing, keep the entered values and show the matching error: no text "نص السؤال مطلوب"; no box or an empty one "نص كل مربع مطلوب"; a text of more than 2,000 characters or a box of more than 500 "النص أطول من الحد المسموح"; more than 10 questions "الحد الأقصى 10 أسئلة قبل الامتحان"

16.5 THE system SHALL let admin copy these questions from another exam with "نسخ من امتحان آخر"

16.6 THE system SHALL NOT treat these questions as content of the exam: they have no points and no correct answer, do not count in the number of questions, never enter the bank, practice exams or the answers PDF, and are not needed for publishing

16.7 WHEN admin changes these questions after the first start, THE system SHALL use the change only for later starts, without W28, and keep for each earlier answer the version that the student answered; it SHALL never delete a question that has an answer

16.8 THE dialog of 9.5 SHALL show the number of these questions, and the preview of 9.10 SHALL show them first

16.9 WHEN admin saves a change of these questions, THE system SHALL record the audit action `exam_intro_changed` with the exam and the IDs of the questions only

## Decisions

The project owner answered or accepted these on 2026-12-27.

| # | Question | Decision |
|---|----------|--------------------|
| 1 | Who sets the date and time of the midterm, the final and other exams with a percentage? | Only admin sets the dates. Teachers choose the questions, points and duration, and publish the exam |
| 2 | A teacher writes a new question for an exam. Does it also go into the question bank of the subject? | Yes. Other teachers can then use it, and practice exams can use it at once (12.6) |
| 3 | A student is ill on the last day of an exam. How long can the student still ask for a makeup exam? The results must wait during this time, because they show the answers | 24 hours after the exam ends. Results also wait while a request has no decision. Demo exams do not wait 24 hours |
| 4 | The results are already visible, and admin then gives a student a makeup exam. Do we hide the results and answers from all students again until it ends? | No. They stay visible (12.1, 12.3) |
| 5 | Admin gives a makeup exam to a student who already started the exam, for example because the internet stopped. Which attempt counts? | The new one, if the student starts it. The old one stays in the history |
