# Requirements Document

**Status:** draft for review by the project manager, 2026-12-26.

## Introduction

This specification covers the books of الأكاديمية العلمية للعلوم الشرعية: admin uploads the scanned PDF of each subject and replaces it when needed, and students, teachers and admin read it online or download it.

It builds on `foundation-auth` (accounts, sessions, permission checks, audit log, confirmation dialogs, message keys) and on `academic-structure` (subjects, classes, offerings, memberships, enrollments, class labels).

**Not in this spec**

- Text extraction from books. It was removed from version 1.
- Attendance, grades, lectures, exams and practice exams of past classes. The brief mentions them under "Books", and specs 5 to 10 cover them.
- Reading inside the site without a connection. A downloaded file can be read offline.
- A record of who read or downloaded a book.

**What the system cannot control:** a downloaded file stays on the device, also after logout or deactivation.

**Mark used in this document:** [OPEN n] depends on point n in "Open Points". The criterion describes the recommended answer.

## Glossary

| Term | Arabic in the UI | Definition |
|------|------------------|------------|
| Book | الكتاب | The scanned book of one subject. It has one or more editions |
| Edition | الطبعة | The version of the book that classes use from one academic year on [OPEN 1] |
| Edition of a class | - | The edition with the latest start year that is not after the academic year of the class. The first edition has no start year and covers all classes before the second edition |
| File | ملف الكتاب | The PDF of an edition. An edition has one current file, and may have older files that only admin sees |
| Reader | - | The page of the site that shows a book online |
| Main membership, subject-only membership, enrollment, assignment, offering | see `academic-structure` | Same meaning as in that spec |
| Added by mistake | أُضيف بالخطأ | Admin's mark on a class that the student should never have been in |

## Requirements

### Requirement 1: Books Page for Admin

**User Story:** As an admin, I need to see the book of every subject so that I notice missing books.

#### Acceptance Criteria

1.1 THE system SHALL provide an admin page "الكتب", linked from the admin dashboard, that lists every subject of the subject list, including stopped subjects

1.2 THE page SHALL show for each subject with a book: the subject name, the number of pages, the file size and the date of the last upload

1.3 WHEN a subject has no book, THE page SHALL show "لا يوجد كتاب" and the button "رفع الكتاب" beside it

1.4 THE page SHALL provide the filter "مواد بلا كتاب", a search by subject name, and pages of 20 subjects

1.5 WHEN no subject matches the search or filter, THE page SHALL show "لا توجد نتائج"

1.6 THE system SHALL allow a subject without a book to be used in classes and offerings without any restriction

1.7 WHEN admin opens the book of one subject, THE system SHALL show all its editions with their start year, and all files of each edition with original file name, number of pages, size, upload date and the name of the admin who uploaded it

1.8 THE system SHALL let admin enter and change an optional book title ("اسم الكتاب") for each edition, and show "كتاب [subject]" where it is empty [OPEN 6]

1.9 WHEN admin stops a subject, THE system SHALL NOT change who may read its book

### Requirement 2: Uploading a Book

**User Story:** As an admin, I need to upload a large scanned PDF, also from my phone, so that students can read it.

#### Acceptance Criteria

2.1 WHEN admin chooses "رفع الكتاب" for a subject without a book, THE system SHALL let admin select one PDF file from the device

2.2 WHILE the file is uploading, THE system SHALL show the uploaded percentage and the text "جارٍ رفع الكتاب. لا تغلق هذه الصفحة"

2.3 WHILE the file is uploading, THE system SHALL show the button "إلغاء الرفع"

2.4 WHEN admin cancels the upload, THE system SHALL stop it and leave the subject as it was

2.5 WHEN admin tries to leave the page during an upload, THE system SHALL ask for confirmation, where the browser allows it

2.6 WHEN the connection is lost during an upload, THE system SHALL show "انقطع الاتصال. سيُستكمل الرفع عند عودته" and keep the part already uploaded

2.7 WHEN the connection returns while the page is still open, THE system SHALL continue the upload from the part already uploaded, not from the beginning

2.8 WHEN the upload is complete, THE system SHALL check the file (Requirement 3) and show "جارٍ فحص الملف…"

2.9 WHEN the file passes the checks, THE system SHALL show admin the subject name, file name, number of pages and size, and let admin view its pages, before anyone else can see it

2.10 WHEN admin chooses "نشر الكتاب" and confirms, THE system SHALL make the file available to the users allowed by Requirements 5 and 6

2.11 THE system SHALL never show an unfinished, unchecked or unpublished file to a teacher or student

2.12 WHEN 24 hours have passed since the last activity on an unfinished or unpublished upload, THE system SHALL remove its data

### Requirement 3: File Checks

**User Story:** As an admin, I need a clear message when a file is wrong so that no student gets a broken book.

#### Acceptance Criteria

3.1 WHEN the selected file is larger than 500 MB, THE system SHALL reject it before the upload starts with error message "حجم الملف أكبر من الحد المسموح (500 ميغابايت)" [OPEN 3]

3.2 WHEN the selected file does not have a PDF name, THE system SHALL reject it before the upload starts with error message "الملف ليس بصيغة PDF"

3.3 WHEN the content of an uploaded file is not a PDF, whatever its name, THE system SHALL reject it with error message "الملف ليس بصيغة PDF"

3.4 WHEN the file is empty, cannot be opened or has no pages, THE system SHALL reject it with error message "الملف تالف أو غير مكتمل. جرّب نسخة أخرى"

3.5 WHEN the file cannot be opened without a password, THE system SHALL reject it with error message "الملف محمي بكلمة مرور. أزل الحماية ثم ارفعه مرة أخرى"

3.6 THE system SHALL make every check of this requirement on the server, also when the browser already made it

3.7 WHEN a file is rejected, THE system SHALL keep the current book unchanged and let admin select another file on the same page

3.8 THE system SHALL store and deliver the uploaded file unchanged

### Requirement 4: Replacing a Book

**User Story:** As an admin, I need to correct a bad scan or add a new edition so that every class has the right book and nothing is lost.

#### Acceptance Criteria

4.1 WHEN a subject already has a book, THE system SHALL offer admin two actions with these explanations: "استبدال الملف" (نسخة أصح أو أوضح من الطبعة نفسها، لجميع الصفوف التي تستخدمها) and "إضافة طبعة جديدة" (كتاب مختلف يبدأ من عام أكاديمي محدد) [OPEN 1]

4.2 THE system SHALL apply Requirements 2 and 3 to both actions

4.3 WHEN admin publishes a replacement file, THE system SHALL use it for every class of that edition, including past classes

4.4 WHEN admin adds a new edition, THE system SHALL require the academic year from which it is used [OPEN 1]

4.5 WHEN admin publishes a new edition, THE system SHALL use it for classes of the chosen academic year and later, until the start year of the next edition, and keep the earlier edition for classes of earlier years [OPEN 1]

4.6 WHEN the subject already has an edition that starts in the chosen year, THE system SHALL reject the request with error message "توجد طبعة تبدأ من هذا العام. استبدل ملفها بدلًا من ذلك"

4.7 WHEN admin publishes a replacement or a new edition, THE system SHALL show in the confirmation dialog the classes whose book will change

4.8 THE system SHALL allow admin to correct the start year of an edition, with the check of 4.6 and the confirmation of 4.7

4.9 WHEN the uploaded file is identical to the current file of the same edition, THE system SHALL reject it with error message "هذا هو الملف الحالي نفسه"

4.10 THE system SHALL keep every published file and edition, and SHALL NOT provide a way to delete them

4.11 THE system SHALL let admin view and download older files, and use one again as the current file with "إعادة استخدام هذا الملف" after confirmation

4.12 THE system SHALL let admin hide an edition with "إخفاء الطبعة" and show it again with "إظهار الطبعة", both after confirmation [OPEN 5]

4.13 WHILE an edition is hidden, THE system SHALL refuse it to teachers and students with the message "هذا الكتاب غير متاح حاليًا", and SHALL NOT show them another edition instead

4.14 UNTIL a replacement is published, THE system SHALL keep the current file available for reading and download

### Requirement 5: Books a Student May Use

**User Story:** As a student, I need the books of all my classes, present and past, so that I can always return to what I studied.

#### Acceptance Criteria

5.1 THE system SHALL allow a student to read and download the books of every class they were ever in, whether its label is حالي, ناجح, لم ينجح or غادر الصف

5.2 WHEN the student has or had a main membership in a class, THE system SHALL give access to the books of all subjects of that class in both semesters, including a subject the student postponed [OPEN 4]

5.3 WHEN a subject was added to a class after the student's main membership ended, THE system SHALL NOT give the student access to its book through that membership

5.4 WHEN the student was ever enrolled in a subject through a class, THE system SHALL give access to its book, also when the enrollment ended early or the subject was later removed from the class

5.5 WHEN the student has only a subject-only membership in a class, THE system SHALL give access only to the books of the subjects the student was enrolled in there

5.6 WHILE a student's membership in a class is marked "أُضيف بالخطأ", THE system SHALL give no access through that membership, starting with the next request

5.7 WHEN a book refused under 5.6 is also allowed through another membership of the student, THE system SHALL keep the access through that other class

5.8 THE system SHALL give the student the edition of the class through which the student has access; a student with classes of different editions SHALL have access to each of these editions

5.9 THE system SHALL refuse a student every book and edition not allowed by 5.1 to 5.8

5.10 WHEN a student was never in a class, THE system SHALL give access to no book

5.11 WHEN a deactivated student is reactivated and logs in, THE system SHALL give the same access as before

### Requirement 6: Books a Teacher or Admin May Use

**User Story:** As a teacher, I need the books of the subjects I teach so that I can prepare my lectures and exams.

#### Acceptance Criteria

6.1 THE system SHALL allow a teacher to read and download the book of every offering with an open assignment of that teacher, including offerings of past and future semesters [OPEN 2]

6.2 THE system SHALL give the teacher the edition used in the academic year of the offering

6.3 WHEN admin ends a teacher's assignment, THE system SHALL refuse the book from the next request, unless another open assignment of the teacher gives access to it [OPEN 2]

6.4 THE system SHALL refuse a teacher every other book

6.5 THE system SHALL allow admin to read and download every book, edition and file, including hidden ones and those of stopped subjects

6.6 THE system SHALL allow only admin to upload, publish, replace, hide or change a book

6.7 WHEN a teacher or student calls an action of 6.6, THE system SHALL change nothing, store no file, and return error message "ليس لديك صلاحية لتنفيذ هذا الإجراء"

### Requirement 7: Protection of Book Files

**User Story:** As the academy, we need every book request checked on the server so that only the right people can open the books.

#### Acceptance Criteria

7.1 THE system SHALL check the session, the account status and the access rules of Requirements 5 and 6 on the server for every request that returns a book, a part of it, a page or a download

7.2 WHEN a visitor without a valid session opens a page or download link of this spec, or calls one of its actions, THE system SHALL redirect to /login, change nothing and return no part of a book

7.3 WHEN any address that delivers book content is opened by a person who may not read that book, or in a browser without a session, THE system SHALL return no part of the book, also if an allowed user copied the address a moment before

7.4 WHEN a teacher or student requests a book that is not theirs, or opens an admin page of this spec, THE system SHALL show the message "ليس لديك صلاحية للوصول إلى هذه الصفحة"

7.5 WHEN a teacher or student requests a book ID that does not exist, THE system SHALL answer exactly as for a book that is not theirs, so that nobody can find valid IDs by guessing

7.6 WHEN an account is deactivated, THE system SHALL refuse every new request for a book from that account, also when a book is already open

7.7 THE system SHALL take the identity of the user from the session, never from the address or the form

7.8 WHEN a user has logged out, THE system SHALL NOT show any book page in that browser, including with the back button or a saved address

7.9 THE system SHALL tell browsers and servers between the user and the site not to store book content delivered to the reader

7.10 THE system SHALL NOT save a copy of a book on the device, except when the user chooses "تحميل"

7.11 THE system SHALL NOT send storage addresses that work without a session, or storage keys, to the browser of a reader

### Requirement 8: Book Lists for Students and Teachers

**User Story:** As a student or teacher, I need to find my books quickly so that I can start reading in a few taps.

#### Acceptance Criteria

8.1 THE system SHALL provide a page "كتبي" for students and teachers, linked from their dashboards

8.2 THE student's page SHALL group the books by class, with current classes first and then the newest academic year first, and show the class name, academic year and label of each class

8.3 THE teacher's page SHALL group the books by academic year, newest first, and show each edition once per year

8.4 THE page SHALL show for each book the subject, the book title if there is one, the number of pages, and the buttons "قراءة" and "تحميل ([size] ميغابايت)"

8.5 WHEN a subject has no book yet, THE page SHALL show the subject with the text "لم يُرفع كتاب هذه المادة بعد" and without buttons

8.6 WHEN an edition is hidden, THE page SHALL show the subject with the message of 4.13 and without buttons

8.7 WHEN a student or teacher has no subjects, THE page SHALL show "لا توجد كتب متاحة لك حاليًا"

8.8 THE system SHALL link each subject on the student's class page and each offering of the teacher to its book

### Requirement 9: Reading Online

**User Story:** As a reader, I need a simple Arabic reader on my phone so that I can read a long scanned book comfortably.

#### Acceptance Criteria

9.1 WHEN an allowed user chooses "قراءة", THE system SHALL show the book inside the site, without another app, in current Safari on iPhone and current Chrome on Android and computers

9.2 THE reader SHALL show one page at a time, fitted to the width of the screen

9.3 THE reader SHALL follow the Arabic page order: "الصفحة التالية" is on the left and "الصفحة السابقة" is on the right

9.4 WHEN the page is not zoomed, THE reader SHALL open the next page when the user swipes from left to right, and the previous page when the user swipes from right to left

9.5 THE reader SHALL open the next page with the left arrow key and the previous page with the right arrow key

9.6 WHILE the first page is shown, THE reader SHALL disable "الصفحة السابقة"; WHILE the last page is shown, it SHALL disable "الصفحة التالية"

9.7 THE reader SHALL show the text "صفحة [number] من [count]", counted from the first page of the file [OPEN 7]

9.8 WHEN the user enters a page number in "الانتقال إلى صفحة", in digits 0123 or ٠١٢٣, THE reader SHALL open that page

9.9 WHEN the entered number is not a page of the book, THE reader SHALL stay on the same page and show "أدخل رقمًا بين 1 و[count]"

9.10 THE reader SHALL let the user zoom up to 4 times with two fingers and with the buttons "تكبير" and "تصغير", and keep the text of the scan sharp up to the quality of the original

9.11 WHILE a page is zoomed, THE reader SHALL move inside the page when the user drags it, and SHALL NOT change the page

9.12 WHEN a user opens a book again, on any device, THE reader SHALL open the last page that user read in that edition

9.13 WHEN the file was replaced and has fewer pages than the saved page number, THE reader SHALL open the last page of the file

9.14 THE system SHALL keep the last page of each user private to that user

9.15 THE reader SHALL work at a width of 360px, upright and sideways, with touch targets of at least 44×44px and an Arabic name for every control for screen readers

### Requirement 10: Large Books and Slow Connections

**User Story:** As a student with a slow connection, I need the book to open without waiting for the whole file so that I can read on my phone.

#### Acceptance Criteria

10.1 THE reader SHALL show a page without downloading the whole file

10.2 WHEN a test book of 300 pages and 150 MB is opened for the first time on a connection of 1.6 Mbps, THE reader SHALL show the first page within 15 seconds

10.3 WHEN the user goes to any page of that test book on the same connection, THE reader SHALL show it within 5 seconds

10.4 THE reader SHALL load at most 2 pages ahead of the page shown, to save the user's data

10.5 WHILE a page is loading, THE reader SHALL show "جارٍ تحميل الصفحة…" and keep the controls usable

10.6 WHEN a page cannot be loaded, THE reader SHALL show "تعذّر تحميل الصفحة. تحقق من الاتصال وحاول مرة أخرى" with the button "إعادة المحاولة", and stay in the book

10.7 WHEN a user reads all pages of a 500-page book one after another on a phone, THE reader SHALL NOT crash or reload the site

10.8 WHILE the session is valid, THE reader SHALL keep loading pages however long the book has been open, without a reload by the user

10.9 WHEN the session ends while a book is open, THE system SHALL redirect to /login at the next page request with message "انتهت صلاحية الجلسة. يرجى تسجيل الدخول مرة أخرى"

10.10 WHEN the file of an open book is replaced, THE reader SHALL show at the next page request "تم تحديث هذا الكتاب. افتحه من جديد" with the button "فتح الكتاب", and SHALL never mix pages of two files

### Requirement 11: Download

**User Story:** As a student or teacher, I need to download the original book so that I can read it without a connection.

#### Acceptance Criteria

11.1 WHEN an allowed user chooses "تحميل", THE system SHALL deliver the original PDF of the edition, identical to the uploaded file

11.2 THE system SHALL name the downloaded file "[book title or كتاب subject].pdf", and add the start year when the edition has one, for example "كتاب الفقه - 2026-2027.pdf"

11.3 THE system SHALL replace characters that are not allowed in file names with "-"

11.4 THE Arabic file name SHALL appear correctly on iPhone, Android and Windows

11.5 WHEN a download is interrupted and the browser asks for the rest, THE system SHALL check the access again and deliver only the missing part

11.6 WHEN the file was replaced before the rest is requested, THE system SHALL NOT join parts of two different files

### Requirement 12: Storage and Failures

**User Story:** As the project team, we need file storage that works locally without an account and fails safely so that a storage problem never damages a book.

#### Acceptance Criteria

12.1 THE system SHALL run all functions of this spec in local development and automated tests without an external account, payment or internet connection

12.2 THE system SHALL be able to use S3-compatible storage in production by changing only the configuration

12.3 WHEN a required storage setting is missing or invalid, THE system SHALL refuse to start and name the setting without showing its value

12.4 THE system SHALL keep book files in private storage that refuses every request without the site's keys

12.5 WHEN storage fails during an upload or publishing, THE system SHALL keep the current book unchanged and show admin "تعذّر حفظ الملف. لم يتغيّر الكتاب الحالي. حاول مرة أخرى"

12.6 WHEN storage fails, or a file is missing, while a user opens or downloads a book, THE system SHALL show "تعذّر فتح الكتاب الآن. حاول مرة أخرى لاحقًا"

12.7 WHEN 12.5 or 12.6 happens, THE system SHALL write an application log entry with the book ID and without storage keys or personal data

12.8 WHILE storage is not available, THE system SHALL keep all pages that need no book file working

12.9 THE development seed SHALL add a generated sample book with several pages, and SHALL NOT include a real book

12.10 THE deployment guide SHALL say that book files need their own backup, together with the database backup

### Requirement 13: Audit and Safe Changes

**User Story:** As an admin, I need a record of every change to a book so that I know who changed it and when.

#### Acceptance Criteria

13.1 WHEN a change of this spec is saved, THE system SHALL record an audit log entry in the same transaction, with one of these actions:

| Change | Action |
|--------|--------|
| First book of a subject published | `book_published` |
| File of an edition replaced | `book_file_replaced` |
| Older file used again | `book_file_restored` |
| New edition published | `book_edition_added` |
| Title or start year changed | `book_edition_updated` |
| Edition hidden or shown again | `book_edition_hidden`, `book_edition_shown` |

13.2 THE system SHALL include in each entry the subject, the edition, and the old and new values; for files these are the original file name, size and number of pages

13.3 WHEN the audit entry cannot be saved, THE system SHALL save no part of the change

13.4 THE system SHALL publish, replace, restore, hide or show a book, or change a start year, only through a request submitted from a confirmation dialog; opening a page SHALL never change a book

13.5 WHEN the same publish request is submitted twice, THE system SHALL publish the file only once

13.6 WHEN the book of the subject changed after admin opened the page, THE system SHALL change nothing and show "تغيّرت البيانات. حدّث الصفحة وحاول مرة أخرى"

13.7 WHEN 13.6 happens after a file was uploaded, THE system SHALL let admin publish that file after the refresh without uploading it again, within the 24 hours of 2.12

## Open Points

Each point needs an answer from the project owner. The recommended answers are used above where marked.

| # | Question | Recommended answer |
|---|----------|--------------------|
| 1 | A subject gets a new edition of its book. Which one do students of past classes see? | The one they studied. For a new edition, admin chooses the academic year it starts from, and older classes keep the old edition. For a better scan of the same book, admin replaces the file and everyone gets the new one. |
| 2 | Which books may a teacher read? The brief says only "a subject's book". | The books of all offerings assigned to the teacher, also from past years. When admin removes the teacher from an offering, access to its book ends too. |
| 3 | How large is the largest scanned book? | A limit of 500 MB per book. With 24 subjects this is at most 12 GB for one edition of each. Please check the size of your largest file. |
| 4 | May a student read the books of all subjects of their class, also a postponed subject and semester 2 before it starts? | Yes. The brief gives the student the books of the class. A student who takes only one subject with a class sees only that book. |
| 5 | May admin hide a book, for example when a wrong file was published and the right one is not ready? | Yes, for as long as admin wants. Nothing is deleted. |
| 6 | Does a book have its own title beside the subject name? | Yes, optional, for example the subject "الفقه" with its book's title. |
| 7 | The printed page number can differ from the page number in the file, because of the cover and first pages. Should the site match the printed number? | Not in version 1. The site shows the page number of the file. |

**For spec 6 (question bank):** the brief gives each book one question bank. Recommended: the bank belongs to the subject and stays the same when a file is replaced or a new edition is added. This needs a decision before spec 6, not now.
