# Requirements Document

**Status:** approved, 2026-12-27. The former open points are decided, see "Decisions" at the end.

## Introduction

This specification covers the admin page "النتائج الجاهزة": after the results of a midterm or final are released, admin finds there one Arabic message per class with the names of the students with full marks, and one PDF per exam with all questions and correct answers, and shares them in WhatsApp by hand.

It builds on `foundation-auth`, `academic-structure`, `books-library` (the reader), `question-bank-exams` (exams, corrections, the release), `exam-taking` (the result of each student) and `grades` (the grade in use).

**References:** "AS", "BL", "QE", "ET" and "GR" are `academic-structure`, `books-library`, `question-bank-exams`, `exam-taking` and `grades`, each with the criterion number. A number without letters is in this document.

**Not in this spec**

- Messages and PDFs for additional and demo exams.
- Sending by the site, a sent status, a "mark as sent" button, and a history of sharing. The site does not know whether admin shared something.
- New warnings and audit actions. This spec changes no data (5.7).

**What the system cannot control:** a message or PDF that was shared stays in WhatsApp as it was, also when a grade or answer changes later.

## Glossary

| Term | Arabic in the UI | Definition |
|------|------------------|------------|
| Ready exam | - | A midterm or final (QE 7.4) that is released (QE 12.1) and not cancelled |
| Message | رسالة العلامة الكاملة | The text for one class and one ready exam |
| Answers PDF | ملف الإجابات | The PDF of one ready exam, the same for all its classes |
| Full marks | العلامة الكاملة | The grade in use of the exam (GR 3.1) is exactly 100% of the exam, before rounding |
| Web Share | - | The share window of the phone or computer, opened by the browser |
| Offering, enrollment, ended early | see `academic-structure` | Same meaning as in that spec |

## Requirements

### Requirement 1: The Page "النتائج الجاهزة"

**User Story:** As an admin, I need all ready messages and PDFs in one place on my phone so that I can share them in a few taps.

#### Acceptance Criteria

1.1 THE system SHALL provide an admin page "النتائج الجاهزة", linked from the admin dashboard, with all ready exams, the one with the latest end first, in pages of 20 exams

1.2 THE page SHALL show for each exam the subject, "امتحان نصفي" or "امتحان نهائي", the semester, the academic year, the answers PDF once, and one message for each class

1.3 THE system SHALL prepare a message for every class that the offering serves, and for every other class through which a student has an enrollment in the offering that did not end early; each class SHALL be shown as in AS 4.6

1.4 THE page SHALL offer filters by class, subject and exam (نصفي or نهائي), which work together; WHEN a class is chosen, THE page SHALL show the exams of this class with only its message

1.5 WHEN no exam is ready, THE page SHALL show "لا توجد نتائج جاهزة"; WHEN a filter finds nothing, it SHALL show "لا توجد نتائج"

1.6 WHEN an exam becomes ready (QE 12.1), THE system SHALL show it from the next request, without an action by admin

1.7 WHILE an exam is not ready, THE page SHALL show nothing about it, also not its name or a date

1.8 WHILE a student has a makeup exam of a ready exam that was not withdrawn and has not ended (QE 12.3), THE page SHALL keep the message and PDF available and show beside them "لدى بعض الطلاب امتحان تعويضي لم ينتهِ. قد تتغير الأسماء، وقد يعرفون الإجابات إذا شاركتها الآن. عددهم: [count]"

1.9 THE system SHALL apply AS 18.9 to the page

### Requirement 2: Names in the Message

**User Story:** As an admin, I need exactly the right names in the message of each class so that no student is forgotten or congratulated by mistake.

#### Acceptance Criteria

2.1 THE system SHALL list in the message of a class every student with full marks whose enrollment in the offering through this class did not end early, also a student who takes only this subject with the class, without saying so

2.2 THE system SHALL compare exact values (GR 5.3): a grade that is only rounded to the maximum SHALL NOT count, for example 5.5 of 5.5 points (ET 10.5) counts; an exam without points (GR 5.1) SHALL give no names

2.3 THE system SHALL use the grade in use whatever its source: a full admin grade SHALL list the student, a lower admin grade SHALL take the student out, and a result that waits on the list of GR 7.5 SHALL count only after admin accepted it

2.4 THE system SHALL use the same order of sources (GR 3.1) for a midterm or final whose percentage is 0

2.5 WHEN a student was transferred, THE system SHALL list the student only with the new class: for a shared offering (AS 13.3) in the message of the same exam, and for another offering (AS 13.4) in the message of its own exam with the moved grade (GR 8.1)

2.6 THE system SHALL NOT list a student whose enrollment ended early, whose membership is marked "أُضيف بالخطأ", or whose account is deactivated; WHEN this is undone, it SHALL list the student again

2.7 THE system SHALL keep listing a student whose enrollment is completed, also after the year result

2.8 WHILE a student has an own makeup exam of this exam that has not ended, THE system SHALL NOT use any attempt of this student (ET 10.5, GR 3.3), also when the makeup exam is already submitted; afterwards the counting attempt (ET 9.4) SHALL decide

2.9 THE system SHALL list full names as they are saved now, in Arabic alphabetical order, and list two students with the same name twice

### Requirement 3: Text and Sharing of the Message

**User Story:** As an admin, I need a finished Arabic text that I only send to the group so that I do not type names on my phone.

#### Acceptance Criteria

3.1 THE system SHALL build the message exactly in this form, with an empty line where it is shown, and with "امتحان نهائي" for a final:

```text
السلام عليكم ورحمة الله وبركاته

الصف: [class]
المادة: [subject]
الامتحان: امتحان نصفي

أسماء من حصل على العلامة الكاملة:
1. [name]
2. [name]

بارك الله فيكم
```

3.2 THE system SHALL begin every line that has text with the invisible right-to-left mark (U+200F), use single line breaks (LF), digits 0123, and write each name, class and subject on one line without other invisible direction characters

3.3 THE message SHALL contain no grade, phone number, ID number, link, or number of students

3.4 WHEN nobody in a class has full marks, THE page SHALL show "لا يوجد طلاب حصلوا على العلامة الكاملة" for this class, and no share or copy button

3.5 THE page SHALL show the whole message as a preview, with its line breaks, before it is shared, and the buttons "مشاركة في واتساب" and "نسخ"

3.6 WHEN the complete address `https://wa.me/?text=[message]`, URL-encoded as UTF-8, has at most 2,000 characters, THE share button SHALL be a normal link to it that opens in a new tab, so that no popup blocker stops it

3.7 WHEN the address is longer, THE share button SHALL open Web Share with the whole message as text; it SHALL never shorten or split a message

3.8 WHEN the browser cannot do 3.7, THE button SHALL copy the message and show "الرسالة طويلة، فتم نسخها. ألصقها في مجموعة واتساب"

3.9 WHEN admin chooses "نسخ", THE page SHALL copy exactly the text of 3.1 and 3.2 and show "تم النسخ"

3.10 WHEN copying fails, THE page SHALL show "تعذّر النسخ. حدّد النص وانسخه بنفسك" and let admin select the text

3.11 WHEN admin closes the share window without sending, THE page SHALL show no error

3.12 THE page SHALL send nothing to WhatsApp or any other outside service before admin chooses the share button, and then only the message, without the address of the page

### Requirement 4: Answers PDF

**User Story:** As an admin, I need a clear PDF with every question and its correct answer so that students can learn from the exam.

#### Acceptance Criteria

4.1 THE PDF SHALL show at the beginning the name of the academy, "إجابات" with the type of the exam, the subject, the classes of the offering, the semester and the academic year

4.2 THE PDF SHALL contain every question of the exam that was not removed (QE 10.5), numbered from 1 in the order of QE 8.8, with the text and options of the version in this exam, the letters أ ب ج د, and below them "الإجابة الصحيحة: [letter]) [option]"

4.3 WHEN the exam shuffles questions or options (QE 9.1), THE PDF SHALL say at the beginning "قد يختلف ترتيب الأسئلة أو الخيارات عمّا ظهر في الامتحان"

4.4 THE PDF SHALL contain no student names, answers of students, grades, points, difficulty, teacher or admin, also not in the properties of the file

4.5 THE PDF SHALL be A4, right to left, with "صفحة [number] من [count]" on each page, and SHALL contain its fonts

4.6 THE PDF SHALL show texts as in QE 3.5 and 3.6: joined Arabic letters, tashkeel at the right letter, Quran marks, ﴿ ﴾, ﷺ, line breaks, and numbers and Latin words in the right order

4.7 WHEN a text has a character that no font of the site can show, THE system SHALL create no PDF and show admin "تعذّر إعداد ملف الإجابات بسبب رمز غير معروف في السؤال رقم [number]. صحّح السؤال في صفحة الامتحان"

4.8 THE PDF SHALL show the longest allowed texts (QE 3.3) completely, and keep a question with its options and answer on one page when they fit on one

4.9 WHEN an exam has 200 questions, THE system SHALL prepare the PDF within 15 seconds, measured on the server

4.10 THE system SHALL name the file "[subject] - [exam type] - [academic year].pdf", for example "الفقه - امتحان نصفي - 2026-2027.pdf", with BL 11.3 and BL 11.4

4.11 WHEN admin opens the PDF of an exam, THE page SHALL show "جارٍ إعداد الملف…", load the file once, and then show the preview and the buttons "مشاركة في واتساب" and "تحميل"; it SHALL NOT load the PDFs of other exams on the list

4.12 THE preview SHALL show all pages inside the site on the browsers of BL 9.1

4.13 WHEN admin chooses "مشاركة في واتساب" for the PDF, THE page SHALL open Web Share with only this file, directly from the tap, because the file is already loaded

4.14 WHEN the browser cannot share this file, THE button SHALL download it and show "تم تحميل الملف على جهازك. افتح مجموعة واتساب وأرفقه من زر الإرفاق"; WHEN sharing fails for another reason, except 3.11, THE page SHALL do the same

4.15 WHEN the PDF cannot be prepared or loaded, THE page SHALL show "تعذّر إعداد الملف. حاول مرة أخرى" with the button "إعادة المحاولة", and the messages SHALL stay usable; the log entry SHALL contain only the exam ID. WHEN the texts are too long for a file, THE message SHALL be "تعذّر إعداد ملف الإجابات لأن نصوص أسئلة هذا الامتحان طويلة جدًا"

### Requirement 5: Always the Current Data

**User Story:** As an admin, I need the message and the PDF to follow every correction so that I never share an old result.

#### Acceptance Criteria

5.1 THE system SHALL answer each request for a message or PDF from the data saved at that moment, also after a changed grade, a correction (QE 10.4), a removed or returned question (QE 10.5), a transfer, or a new name

5.2 THE system SHALL build one message or PDF from one state of the data, never from a mix of before and after a change

5.3 WHILE the page is open and visible, and when admin returns to it, THE page SHALL replace a message or a loaded PDF that no longer matches the saved data within 60 seconds, and show "تغيّرت النتائج. راجع النص والملف قبل المشاركة"

5.4 WHEN grades of this exam for students of the class changed after the release, THE page SHALL show beside the message "تغيّرت علامات بعد ظهور النتائج. آخر تغيير: [date] في [time]"

5.5 WHEN the exam was corrected after the release (`exam_corrected`, QE 15.1), THE page SHALL show beside the PDF "صُحّح الامتحان بعد ظهور النتائج. آخر تصحيح: [date] في [time]"

5.6 WHEN a ready exam is cancelled, THE system SHALL refuse its messages and PDF from the next request; WHEN it is restored and released, it SHALL offer them again

5.7 THE system SHALL save nothing when admin opens, copies, shares or downloads something of this spec, and SHALL show no sign that something was shared

### Requirement 6: Permissions and Secrecy

**User Story:** As the academy, we need answers and names to be available only to admin and only after the release so that no exam leaks.

#### Acceptance Criteria

6.1 THE system SHALL allow only admin to open the page, the messages and the PDFs

6.2 WHEN a teacher or student requests anything of this spec, also a teacher of the offering, THE system SHALL return no data and show the message of AS 20.4, the same for every exam and class ID, existing or not

6.3 WHEN a visitor without a valid session requests anything of this spec, THE system SHALL apply AS 20.3

6.4 THE system SHALL check for every request, on the server and with the one check of QE 12.2, that the exam is ready, and refuse everybody before that, also admin and also with a direct address, without a file, name or answer in the response

6.5 WHEN admin requests a midterm or final that is not ready, THE system SHALL show "نتائج هذا الامتحان غير جاهزة"; for an additional or demo exam, a class that does not belong to the exam, or an ID that does not exist, it SHALL show the message of AS 18.11

6.6 THE system SHALL deliver messages and PDFs only through requests with a session, never through a public address, and tell browsers and servers in between not to store them; QE 12.8 SHALL apply after logout

6.7 THE system SHALL create the PDF inside the site, without an outside service, and QE 12.7 SHALL apply to its logs, also for names of students

6.8 THE spec SHALL be finished only after a test on a real Android phone and a real iPhone: Arabic text, line breaks and numbering in WhatsApp, choosing a group, a short and a long message, sharing the PDF and its file name

6.9 THE development seed SHALL add a ready midterm with two classes, one with and one without full marks, and a ready final with a correction after the release

## Decisions

The project owner answered or accepted these on 2026-12-27.

| # | Question | Decision |
|---|----------|--------------------|
| 1 | Is the text of the message in 3.1 right for the groups, also for women's classes? | Yes, with "بارك الله فيكم" as the last line |
