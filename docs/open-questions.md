# Open Questions

Contradictions and gaps in the brief, steering files, skills and the project owner's messages that do not affect `foundation-auth`. Answer each one before writing the requirements of the spec it affects.

**State on 2026-12-28:** every question in this file has its answer or decision below, and the specs are built. Nothing here is open. The questions that wait for the owner now are in [owner-review.md](owner-review.md).

The spec names in the table below were proposed names from before the specs existed: `question-bank` and `official-exams` became `question-bank-exams` and `exam-taking`, and `ready-results` became `results-publishing`.

| # | Question | Affects spec |
|---|----------|--------------|
| 1 | One question bank, or separate ones? | `question-bank`, `official-exams`, `practice-exams` |
| 2 | When do students see results if there are makeup exams? | `official-exams`, `grades`, `ready-results` |
| 3 | Who can see correct answers before the end date? | `question-bank`, `official-exams` |
| 4 | How exactly do practice exams work? | `practice-exams` |
| 5 | Where do answer explanations come from? | `question-bank`, `practice-exams` |
| 6 | Is there a daily limit on practice exams? | `practice-exams` |
| 7 | Does the app extract book text with AI? | `book-text-extraction` |
| 8 | How does a student repeat a subject with a limit of 3 subjects? | `academic-structure`, `grades` |
| 9 | When does a student move to the next year? | `academic-structure`, `grades` |
| 10 | Can teachers add exams with a percentage? | `question-bank-exams` |
| 11 | Which teacher enters the recitation result? | `grades` |
| 12 | Until when can a teacher change attendance? | `lectures-attendance` |
| 13 | Which digits does the site show? | all pages |
| 14 | Sample files | `books-library`, `book-text-extraction`, `question-bank-exams` |
| 15 | Is the extracted book text still needed? | `book-text-extraction` |
| 16 | Can admin move a student to year 3 with a failed recitation? | `academic-structure`, `grades` |
| 17 | Which label does the old class get when a student has a failed subject? | `academic-structure` |
| 18 | Which class of the new year does an automatically moved student join? | `academic-structure` |
| 19 | A student was added to a wrong class by mistake. Do they see it forever? | `academic-structure` |
| 20 | How do students who are already in years 2 to 4 start? | `academic-structure`, `grades` |
| 21 | What happens to grades when a student changes class in the middle of a semester? | `grades` |
| 22 | Do teachers see the phone numbers of their students? | `academic-structure` |

## 1. One question bank, or separate ones?

**Affects:** `.kiro/specs/question-bank/`, `.kiro/specs/official-exams/`, `.kiro/specs/practice-exams/`

- [Brief, "Question bank and official exams"](product-brief.md#question-bank-and-official-exams): each book has one question bank. Teachers pick official exam questions from it, and students' practice exams use it too.
- [security.md, "Exam Content Secrecy"](../.kiro/steering/security.md#exam-content-secrecy): the official and practice question banks "must be separate databases/tables".

Practice exams show correct answers after submission. With one shared bank, a student could see an official exam question and its answer before the exam.

**Recommendation:** Two separate pools per book: official and practice. Admin chooses the pool when importing. A question in the official pool never appears in practice exams.

**Answer (2026-12-26):** One bank per book, with hundreds of questions that cover the whole book. Practice exams and official exams both use it. Teachers see the whole bank and can also write their own questions. (Together with the rule that exam questions must not leak: a question in an official exam is left out of practice until its results are released.)

## 2. When do students see results if there are makeup exams?

**Affects:** `.kiro/specs/official-exams/`, `.kiro/specs/grades/`, `.kiro/specs/ready-results/`

- [Brief, "Question bank and official exams"](product-brief.md#question-bank-and-official-exams): grades and correct answers stay hidden "until the exam END DATE".
- The same section: "Results are published only after all makeup exams end."

If results appear at the end date, a student with a later makeup exam could learn the answers from others.

**Recommendation:** Everyone sees results at the same time: after the end date and after the last makeup exam ends.

**Answer (2026-12-26):** As recommended.

## 3. Who can see correct answers before the end date?

**Affects:** `.kiro/specs/question-bank/`, `.kiro/specs/official-exams/`

- [permission-review skill](../.kiro/skills/permission-review/SKILL.md), "Sensitive Operations": viewing answers before the end date is allowed for "nobody, including admin".
- [Brief, "Grades"](product-brief.md#grades): "Admin sees everything." Teachers also write exam questions, so they know the answers.

**Recommendation:** Admin and the teachers of that offering can see them, because they write the questions. Students never see them before the results are released.

**Answer (2026-12-26):** As recommended.

## 4. How exactly do practice exams work?

**Affects:** `.kiro/specs/practice-exams/`

- **Source:** the [brief, "Books"](product-brief.md#books) calls them "AI practice exams". ["Practice exams"](product-brief.md#practice-exams) says questions are picked at random from the bank.
- **Number of questions:** ["Question bank and official exams"](product-brief.md#question-bank-and-official-exams) says "a maximum of 30". "Practice exams" says "30 questions".
- **Subjects:** "Practice exams" says "an enrolled subject". "Books" also allows subjects of past classes.

**Recommendation:** AI prepares practice questions from the approved book text in batches, admin approves them, and practice exams pick randomly from the approved ones. The student chooses 5 to 30 questions, for current and past subjects.

**Answer (2026-12-26):** Practice questions come only from the question bank. It is prepared outside the app and imported. No AI. The student chooses 5 to 30 questions, for current and past subjects.

## 5. Where do answer explanations come from?

**Affects:** `.kiro/specs/question-bank/`, `.kiro/specs/practice-exams/`

- [Brief, "Practice exams"](product-brief.md#practice-exams): after submission, students see explanations.
- [Brief, "Question bank and official exams"](product-brief.md#question-bank-and-official-exams): the imported Word files contain only the question text and the options.

**Recommendation:** Optional. AI questions include an explanation, and Word files may include one. If there is none, show only the correct answer.

**Answer (2026-12-26):** There are no answer explanations in the app.

## 6. Is there a daily limit on practice exams?

**Affects:** `.kiro/specs/practice-exams/`

- [security.md, "Rate Limiting"](../.kiro/steering/security.md#rate-limiting): 50 practice exams per student per day.
- [Brief, "Practice exams"](product-brief.md#practice-exams): "Available to students at any time", with no limit mentioned.

**Recommendation:** Keep 50 per student per day.

**Answer (2026-12-26):** As recommended.

## 7. Does the app extract book text with AI?

- Brief, "Book text extraction": admin uploads ready text, or extracts it later by manual entry or external OCR tools.
- Project owner's message of 2026-12-26: the second option is extraction inside the app through an AI API, which may be paid.

**Recommendation:** Yes, add AI extraction, and keep ready text and manual entry too. The price is checked and approved by the project owner first.

**Answer (2026-12-26):** Accepted as recommended, but answer 4 removes the reason for the text. See question 15.

## 8. How does a student repeat a subject with a limit of 3 subjects?

- Brief, "Academic structure": at most 3 subjects in a semester, and a student may repeat "failed subjects".
- Project owner's message: a student may repeat "one failed subject while in the next year". Each semester already has 3 subjects, so this makes 4.

**Recommendation:** 3 normal subjects plus at most 1 repeated subject in a semester.

**Answer (2026-12-26):** Always at most 3 subjects per semester, because there are only 3 time slots. When a student repeats a subject, admin chooses which subjects of the new semester to keep.

## 9. When does a student move to the next year?

The brief gives the pass mark (60) and the recitation rule for year 3, but not how many failed subjects are allowed.

**Recommendation:** No failed subject: "ناجح". One failed subject: "ناجح", moves up and repeats that subject. Two or more: "لم ينجح", repeats the year. The site suggests the label and admin confirms it.

**Answer (2026-12-26):** No failed subject: moves automatically. With failed subjects: admin chooses to move or keep the student. Admin can give any student any subject from any year.

## 10. Can teachers add exams with a percentage?

- Brief, "Question bank and official exams": admin and teachers can create additional official exams or demo exams.
- Brief, "Exams and percentages": admin adds official exams; teachers create demo exams.

**Recommendation:** Only admin adds exams with a percentage. Teachers can add 0% demo exams, and add the questions to all exams of their offerings.

**Answer (2026-12-26):** No. Only admin adds exams with a percentage.

## 11. Which teacher enters the recitation result?

Recitation belongs to a semester, not to a subject, so it has no clear teacher.

**Recommendation:** Admin, or any teacher who teaches that student in that semester.

**Answer (2026-12-26):** As recommended.

## 12. Until when can a teacher change attendance?

The brief says admin can correct attendance. It does not say whether the teacher can fix a mistake.

**Recommendation:** The teacher can change it until the end of the same day. After that, only admin. Every change is audited.

**Answer (2026-12-26):** As recommended.

## 13. Which digits does the site show?

arabic-ui.md allows both 0123 and ٠١٢٣.

**Recommendation:** 0123 everywhere. Users can still type both.

**Answer (2026-12-26):** As recommended.

## 14. Sample files

**Needed:** one real Word file of questions, to see how the correct answer is marked, and one scanned book PDF.

**Recommendation:** Put them in a `samples/` folder in the project. It is ignored by Git.

**Answer (2026-12-26):** Approved: the Aiken format in Arabic with a difficulty line and always 4 options. See the example in the brief, "Question bank and official exams". A sample book is no longer needed.

## 15. Is the extracted book text still needed?

The text was only for generating questions with AI. Now the questions are prepared outside the app, so nothing uses the text.

**Recommendation:** Remove spec 4, `book-text-extraction`, from version 1. It saves work and AI costs. Students still read and download the scanned books.

**Answer (2026-12-26):** As recommended. Spec 4 is removed.

## 16. Can admin move a student to year 3 with a failed recitation?

- Brief, "Grades": all 4 recitations of years 1 and 2 must be passed before enrolling in year 3.
- Answer 9: students with no failed subject move automatically, and admin can give any student any subject.

**Recommendation:** The move to year 3 stays blocked until all 4 are passed, also for admin. Admin can still give the student single subjects.

**Answer (2026-12-26):** Changed. To move to year 3, a student must recite 2 juz' (40 Quran pages) in one session, pass or fail. If they pass they can move up, if not they do not. Admin and teachers enter the result, and admin can change it. The semester recitations are still recorded as before. General rule: admin can do anything in the app, so rules warn admin but do not block them.

## 17. Which label does the old class get when a student has a failed subject?

**Recommendation:** It follows admin's choice. Moved up: "ناجح". Kept in the same year: "لم ينجح".

**Answer (2026-12-26):** As recommended.

## 18. Which class of the new year does an automatically moved student join?

There can be several classes in each study year, for example men, women morning and women evening.

**Recommendation:** Admin sets a "next class" once for each class. Without it, the student waits on a list until admin chooses.

**Answer (2026-12-26):** As recommended.

## 19. A student was added to a wrong class by mistake. Do they see it forever?

The brief says a student permanently keeps every class they were ever enrolled in.

**Recommendation:** No. Admin can mark it "أُضيف بالخطأ", only while the student has no attendance, exam or grade there. The student then does not see the class, and admin still sees the record.

**Answer (2026-12-26):** As recommended.

## 20. How do students who are already in years 2 to 4 start?

Their old results and recitations are not in the site.

**Recommendation:** Admin adds them directly to their class and confirms their old recitations by hand. Old grades are not entered, so the overall grade counts only years studied in the site.

**Answer (2026-12-26):** As recommended.

## 21. What happens to grades when a student changes class in the middle of a semester?

**Recommendation:** The grades of the same subject move with the student, and admin can correct them.

**Answer (2026-12-26):** As recommended.

## 22. Do teachers see the phone numbers of their students?

**Recommendation:** No, only the name and class.

**Answer (2026-12-26):** As recommended.

## 23. A subject gets a new book. Which book do students of past classes see?

**Recommendation:** The one they studied. Admin chooses the academic year the new book starts from, and older classes keep the old book. A better scan of the same book replaces the file for everyone.

**Answer (2026-12-26):** As recommended.

## 24. Which books may a teacher read?

The brief says only that teachers can read "a subject's book".

**Recommendation:** The books of all subjects they teach or taught. When admin removes a teacher from a subject, they can no longer open its book.

**Answer (2026-12-26):** A teacher keeps the books of every subject they ever taught, also after being removed. The same for students.

## 25. How large is the largest scanned book file?

**Recommendation:** A limit of 500 MB per book.

**Answer (2026-12-26):** As recommended. The size of the largest file is not known yet.

## 26. When a book is replaced by a new one, does the question bank change?

The brief says each book has one question bank.

**Recommendation:** No. The bank belongs to the subject and stays the same. Admin and teachers can still edit the questions.

**Answer (2026-12-26):** As recommended.

## 27. May admin release grades when the percentages of a subject do not total 100%?

The final grade would then be wrong, for example at most 90 instead of 100.

**Recommendation:** Yes, after a clear warning and a confirmation, like the other rules for admin.

**Answer (2026-12-26):** As recommended.

## 28. Does a lecture need more than a date and times?

For example a room, a title or a link to an online meeting.

**Recommendation:** No, not in version 1. If some classes meet online, one optional field "المكان أو الرابط" is easy to add.

**Answer (2026-12-26):** No.

## 29. A student changes class in the middle of a semester. Does the attendance move with the grades?

**Recommendation:** No. It stays with the lectures of the old class, because the student attended them there. The student and admin still see it.

**Answer (2026-12-26):** No, it stays with the old class. Admin can see it and change it.

## 30. Is a limit of 50 wrong logins from one internet address too low?

Many students can share one address, for example on the Wi-Fi of the academy or with the same phone company. After 50 wrong tries in 15 minutes, all of them are blocked for 15 minutes.

**Recommendation:** Raise it to 200. The limits of 5 tries per student and 20 per phone number stay, and they protect each account.

**Decision (2026-12-26):** 200, as recommended. The project owner was told and did not object. It can be changed at any time.

## 31 to 39. Exams and grades

**Answer (2026-12-27):** 33 and 39 as recommended, 34 changed to no. The project owner was told that the others follow the recommended answers and did not object.

| # | Question | Recommended answer | Spec |
|---|----------|--------------------|------|
| 31 | Who sets the date and time of the midterm, the final and other exams with a percentage? | Only admin. Teachers choose the questions, points and duration, and publish | `question-bank-exams`, open 1 |
| 32 | Does a question that a teacher writes for an exam also go into the question bank? | Yes | `question-bank-exams`, open 2 |
| 33 | How long after an exam can a student ask for a makeup exam? Results wait during this time | 24 hours, and until admin decided about every request. Not for demo exams. | `question-bank-exams`, open 3 |
| 34 | Results are visible, then admin gives a makeup exam. Are results and answers hidden from all students again? | **Answer (2026-12-27): no.** They stay visible. Only the student with the makeup exam does not see them until it ends | `question-bank-exams`, open 4 |
| 35 | A student who already started the exam gets a makeup exam. Which attempt counts? | The new one, if the student starts it. The old one stays in the history | `question-bank-exams`, open 5 |
| 36 | The site starts in the middle of a year. How is the year grade of a student with only one semester calculated? | From that semester alone, with a note. The year counts in the overall grade | `grades`, open 1 |
| 37 | A student moved up with a failed subject and still has not passed it a year later. Do they move up automatically again? | No, admin decides | `grades`, open 2 |
| 38 | Is the semester recitation only pass or fail, or a number with the pass mark 60? | Only pass or fail. 60 is for subjects | `grades`, open 3 |
| 39 | New rule from the project owner (2026-12-27): while an exam is open, the student cannot generate practice exams until it closes. Does this mean all subjects, or only the subject of the exam? | Only the subject of the exam, because an exam can stay open for days | `practice-exams` |

## 40 and 41. Taking exams

| # | Question | Recommended answer | Spec |
|---|----------|--------------------|------|
| 40 | The internet of a student stops during the exam. Does the time continue, and do answers that arrive after the end count? | The time continues and late answers do not count. Everything that arrived before counts. The student can ask for a makeup exam | `exam-taking`, open 1 |
| 41 | May teachers and admin see answers and points of finished students before the release? | Yes, to find wrong questions early | `exam-taking`, open 2 |

## 42 to 44. Results and practice exams

**Answer (2026-12-27):** 42: the last line is "بارك الله فيكم". The project owner was told that 40, 41, 43 and 44 follow the recommended answers and did not object.

| # | Question | Recommended answer | Spec |
|---|----------|--------------------|------|
| 42 | Is the text of the full-marks message right for the WhatsApp groups, also for women's classes? | Yes, see `results-publishing` 3.1 | `results-publishing`, open 1 |
| 43 | Does an open demo exam (0%) also stop practice exams in its subject? | No. It can stay open for weeks (its questions may be in practice, see 48) | `practice-exams`, open 1 |
| 44 | How long can a student open the questions and answers of an old practice exam? | 24 hours, then only the score. Otherwise a question that disappears shows that it is in the next exam | `practice-exams`, open 2 |

## 45. New wishes of the project owner (2026-12-27)

- Admin and teachers can share the link of a running exam. After the login, the student reaches the exam: `exam-taking` Requirement 17.
- One exam for several classes at the same time: they share one offering, `academic-structure` 5.8 and `question-bank-exams` 7.7. The class comes from the database.
- Questions before the exam, open or checkboxes, required or not, only by admin: `question-bank-exams` Requirement 16 and `exam-taking` Requirement 18.

## 46. Login (2026-12-27)

- Login is only phone number + ID number, for every role. No password and no activation code: `foundation-auth` Requirement 10.
- No extra login step for admins. The owner knows the risk: whoever knows both numbers of an admin can enter as that admin.

## 47. Word files, verses and colors (2026-12-27)

- The first sample file (the plain format of `question-bank-exams` 5.1) is right. It is the format that the site shows and that the guides explain. The other accepted forms of 5.2 stay, because they help when a file was typed a little differently.
- Verses and hadiths get tashkeel, and there are no fill-in questions about them.
- Main color blue, but not too much: `.kiro/steering/arabic-ui.md`.

## 48. Practice questions and logins during an exam (2026-12-27)

- **Practice:** "the bank will have all the questions, the practice exams can have exams questions, if the real exam start, then a student can not do practice exam until the exam end". This replaces the second part of answer 1 and the reason in 43: no question is left out of practice because of an exam. Only hidden questions are left out.
- What this means: before the exam, a student can meet questions of the exam in practice, with their correct answers. The site does not say which ones they are.
- **Another login during an exam:** no extra entry, no list for admin and no message for the student (P1 to P3 of the design of `exam-taking`).

## 49. Two classes on the same days (2026-12-27)

A student left class A on a day, and admin adds them to class B from an earlier day, so for some days the student is in both classes and on both attendance lists. Owner: "Show admin a warning, and let them continue. This fits your rule that admin is never blocked."
