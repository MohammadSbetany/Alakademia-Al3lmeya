# Design Document

**Status:** reviewed and corrected, 2026-12-27, waits for approval. Requirements: [requirements.md](requirements.md) (61 criteria). Builds on `foundation-auth` (FA), `academic-structure` (AS), `books-library` (BL), `question-bank-exams` (QE), `exam-taking` (ET) and `grades` (GR).

SQL and long code are not copied here. They are in `src/`, with comments. §17 lists what the review changed.

Numbers such as 3.6 are criteria. "§6" is a section of this document. A trial version of the code was type-checked and run inside the joined code of all lanes (`lane/review-auth`, 2026-12-27) on PostgreSQL 16 with Prisma 7.10.1 and Next.js 16.5.3. §13 says what was tested and what was not.

## 1. Key decisions

| # | Decision | Reason |
|---|----------|--------|
| D1 | No table, no column, no migration, no audit entry | 5.7: this spec changes no data. Everything is calculated at each request, so it is never old |
| D2 | "Released" is only `isReleased(now)` of QE §7.1, inside every query. The grade is only `gradeInUse()` of GR §3.3 | One definition for all specs. No own condition about dates, no second calculation |
| D3 | Every page, message and PDF reads in one transaction: `RepeatableRead` and `SET TRANSACTION READ ONLY` | 5.2 and 5.7. The database itself refuses a write |
| D4 | The PDF is made by Typst (`@myriaddreamin/typst-ts-node-compiler` 0.7.0, Apache-2.0) in a process of its own, one file at a time, and never stored | Tested: Arabic, tashkeel, Quran marks and numbers are right. A process, not a thread: see §6.1. `pdfkit` wrote 12.5 as "5.21" and mixed the word order. Chromium would need a whole browser on the server |
| D5 | Export as PDF/A-2u | Fonts are inside, and a sign without a shape is an error, never an empty box (4.5, 4.7) |
| D6 | The page asks every 30 s for short marks (hashes) and loads itself again only when one differs | 5.3 within 60 s, without loading everything each time |
| D7 | The note of 5.4 is derived from saved times, not stored | No hook in `grades` is needed |
| D8 | The preview uses pdfjs of the books reader | 4.12, and no new viewer |

## 2. Files

```
src/lib/ready-results/     # index, view (reads), full-marks, message, answers (pure), answers-pdf, answers-maker.mjs, answers.typ, file-name, fonts/*.ttf
src/lib/share/index.ts     # whatsAppAddress, also for ExamLink (ET 17.2)
src/lib/question-bank/font.ts        # needsQuranFont, moved out of QuestionText.tsx
src/lib/db/queries/ready-results.ts  # The only SQL of this spec
src/lib/i18n/messages/ar.ts          # readyResults
src/components/share/      # share.ts (copy, share window, save), ShareText
src/components/ready-results/        # ReadyExam, AnswersFile, AnswersPages, ResultsWatch, ReplacedNote
src/app/admin/ready-results/page.tsx and [examId]/page.tsx
src/app/api/ready-results/[examId]/answers/route.ts and marks/route.ts
```

All Arabic texts go into `ar.ts`: a test refuses them in other files. The same test reads every file in `src/` except `.png`: it must also leave out `.ttf`.

## 3. Data and SQL

All in `src/lib/db/queries/ready-results.ts`.

| Function | Gives |
|----------|-------|
| `countReady`, `findReady` | Midterms and finals that are released, latest end first, with filters; number of students with an open makeup exam (1.8) |
| `findReadyClasses` | Classes that the offering serves, and other classes through which a student takes it (1.3). `serves` tells them apart |
| `findReadyStudents` | Enrollments that did not end, without mistake, account not deactivated (2.6). The class is the one of the membership, so a transferred student is only in the new class (2.5) |
| `lastGradeChanges` | For 5.4, see §5 |
| `changesOfMovedGrades` | For 5.4, the same for a grade that came with a transfer, see §5 |
| `answerVersions` | Hash of question IDs and versions. A version never changes, so an equal hash means equal content |
| `findAnswers` | Texts, options and the place of the correct option |
| `readyChoices` | Filter choices, only from ready exams (1.7) |
| `isMidtermOrFinal` | Chooses between the two texts of 6.5 |

IDs from outside are read with `changeInput.id`, which makes them small letters. With `z.uuid()`, an ID in capital letters found the exam but no class.

`findReadyClasses` must stay one flat `UNION`: a subquery for each class took 1,303 ms, now 4 to 11 ms.

## 4. Pure functions and reads

```ts
countedGrade(e: EnrollmentFact, examId: string): PartGrade | null
hasFullMarks(e: EnrollmentFact, examId: string): boolean
fullMarksMessage(facts: MessageFacts, words: MessageWords): string
whatsAppAddress(message: string): string | null   // null above 2,000 characters
answersData(facts: AnswersFacts, words: AnswersWords): AnswersData
needsQuranFont(question: readonly string[]): boolean
answersFileName({ subject, type, year }): string
answersPdf(data, signal?): Promise<{ bytes } | { unknownSignIn: number } | 'BUSY'>
getReadyResults(rawQuery, now?): Promise<ReadyPage>
getReadyExam(examId, classId, now?): Promise<ExamView | 'NOT_READY' | 'NOT_FOUND'>
getMarks(examIds, classId, now?): Promise<Record<string, string>>
getAnswers(examId, now?): Promise<{ data; subject; type; year } | 'NOT_READY' | 'NOT_FOUND'>
```

**Full marks:** an exam without points gives nobody; a missing exam does not count; points and total are compared as exact fractions. While an own makeup exam is open, only an admin grade counts.

**Message:** each line with text starts with U+200F, LF, digits 0123 in class and subject, names cleaned with `normalizeName`, sorted with `compareArabic()`. `[class]` is only the name of the class. The page shows study year and academic year beside it.

**Link:** an Arabic letter needs 6 characters in an address. A message without names already has 820, and 7 names of five words fit. Longer lists use the share window (3.7).

## 5. Always current

- `mark` is a hash of everything shown about an exam. `answersMark` is a hash of the content of the PDF only.
- `ResultsWatch` asks `GET /api/ready-results/marks?exam=…&class=…` every 30 s while visible, when admin returns, and after a logout in another tab. A different mark → `router.refresh()`. A failed request changes nothing. A redirect opens the login.
- (Added while building:) `ResultsWatch` is around the exams. They disappear at once when the session has ended, and when the page is left, so the memory of the browser never holds them for its back button; coming back loads the page again. A page that the back button brings inside the site is checked at once.
- `AnswersFile` has `answersMark` as its key: an old file disappears at once, before the new one is loaded. `ReplacedNote` shows the text of 5.3.
- **Note of 5.4:** the latest time after the release of: an entered grade (`saved_at`); a later `USED` row with another result; the end of a makeup exam with an attempt, or its withdrawal after that end, because the old result is then back; `corrected_at` when a student of the class has a result from the exam. The first `USED` row does not count, because it only writes down what was there. For a moved grade (GR 8.1): the same changes, the correction and the release of the same exam in the old enrollments.

## 6. Answers PDF

### 6.1 Making it

`getAnswers` reads. Then `answersPdf` starts `answers-maker.mjs` with `spawn`, outside the transaction: the data goes in on stdin as JSON, the file comes out on stdout. Texts are data, so nothing in a question is ever a command.

- **Why a process:** in a thread, the compiler kept about 95 MB for each file until the site ended: 40 files took 3.7 GB. A thread also cannot be stopped in the middle, and a crash would end the site. With a process, the program that started them stayed below 150 MB after 40 files.
- It gets an empty environment, so it knows no secret. Its error output is thrown away, because it can contain texts of questions. After 30 s it is stopped. (Added later:) when it was stopped for its time or its memory, trying again cannot help. So `answersPdf` throws `AnswersTooLong`, and the answer is 422 with "تعذّر إعداد ملف الإجابات لأن نصوص أسئلة هذا الامتحان طويلة جدًا". Measured with 200 questions of the longest texts: 2 s, with a line break after every 20 letters 6 s. Only texts of almost nothing but line breaks (about 1,000 in each question) are stopped.
- One file after another, because one needs 500 MB, and up to 1.4 GB for 200 questions that are all full of Quran text. (Added while building:) at most 5 others wait. More are refused at once with `'BUSY'`, so an admin who clicks many times cannot fill the memory. When the browser ends its request, its file is stopped, or loses its place.
- (Added while building:) above 2 GB the program ends itself, with `SIGUSR2`. A `SIGKILL` comes from the system without free memory: then it is not the fault of the texts, and admin is told to try again. 200 questions with 2,000 marks on one letter took 5 GB. It also ends when the site has ended.
- **Unknown sign (4.7):** the exit code says so, with the number of the first question that has one. (Changed by the security review:) every sign is tried once, each in a place of its own, before the file is made. The compiler crashes at a sign without a shape when a line ends there, so the file itself cannot be used to find it.
- **A sign without a shape in the name of a class or subject** (a star, for example) is left out in the heading of the file. 4.7 speaks only of questions, and without this rule question 1 was blamed. Texts of questions are never changed.
- Control characters and U+FEFF, which have no shape at all, are left out. Word files can have U+FEFF, and this kind of file must not.

### 6.2 Layout

- A4, right to left, "صفحة 1 من 13" at the bottom. Only served classes are named; without any class the line is left out.
- Font for the whole question by `needsQuranFont`, the rule of `QuestionText.tsx` (Quran marks, or a hadith in « » with tashkeel).
- Direction for each text as `dir="auto"`: the first letter decides, without a letter left to right. The year has U+2066 and U+2069 around it, or it would read 2027-2026.
- Each class name has U+2068 and U+2069 around it, so Latin names keep their order.
- A question stays on one page. Every question is measured, and may break only when it is higher than a page. A guess from the number of characters lost lines.
- A word of more than 20 letters may break, as `wrap-anywhere` does on the pages: U+200D U+200B U+200D goes in after each 20 letters. The joiners keep the letters joined. Without it, a long word or address ran out of the page. In the template, U+200B is a text of its own: otherwise the compiler lets the sign before it hang out of the line, onto the letter of the option.

### 6.3 Route

`GET /api/ready-results/[examId]/answers`: `PRIVATE_HEADERS` of BL (`private, no-store`), name by BL `downloadName` and `attachment`. Refusals are one Arabic sentence as plain text: 404 not found, 409 not ready, 422 unknown sign or texts that are too long, 500 failed, 503 too many files wait (§6.1, with the text of 4.15). The log has only the exam ID. The session and the role are checked again after the file is made, because it can wait for others for minutes.

### 6.4 Preview

All pages under one another; only pages near the screen have a picture, so a phone can hold a long file. **The canvas needs `dir="ltr"`:** it takes the direction of the page, and pdfjs then breaks the letters apart and loses the dot of 2.5. The books reader already has it.

## 7. Copying and sharing

| Case | What happens |
|------|--------------|
| Short message | Normal link to `wa.me`, new tab, `noopener noreferrer` |
| Long message | `navigator.share({ text })`; not possible → copy, with the text of 3.8 |
| Copy | `navigator.clipboard`; missing or refused → hidden text field and `execCommand('copy')`, which works without HTTPS; refused too → the text is selected, with the text of 3.10 |
| PDF | `canShare` and `share({ files })` directly in the tap; not possible or failed → saved, with the text of 4.14 |
| Share window closed | Nothing (`AbortError`) |

Browsers offer the share window only with HTTPS. In the local network without it, the fallbacks work, so the share window and the PDF of 6.8 can be tested on phones only on the hosted site.

## 8. Pages

- `/admin/ready-results`: three filters, 20 exams for each page, one card for each exam: notes, link "عرض ملف الإجابات", one message for each class inside `<details>`, open when a class is chosen.
- `/admin/ready-results/[examId]?class=`: one card, with the PDF. Only here a PDF is loaded (4.11). (Changed while building:) the messages are above the file and closed, because the preview can have 280 pages. The list gives the class of its filter to this address.
- (Changed while building:) the buttons of a message are above its text: 60 names are several screens long on a phone.
- Phone: one column, 360 px, targets of 44 px. Desktop: filters in three columns, list up to `max-w-5xl`, file up to `max-w-3xl`.
- Dashboard of admin: link with the icon `results`.

## 9. Permissions

| Page or route | Admin | Teacher, also of the offering | Student | Visitor, deactivated |
|---|:-:|:-:|:-:|:-:|
| Both pages, both routes | Allowed | `/403` | `/403` | `/login` |
| Not ready | "نتائج هذا الامتحان غير جاهزة" | `/403` | `/403` | `/login` |
| Additional, demo or unknown exam, class of another exam | "الصفحة غير موجودة" | `/403` | `/403` | `/login` |

The role is checked before the ID is read, so the answer is the same for every ID.

## 10. What never leaves the server

Correct answers and names before the release; grades, points, difficulty, phone and ID numbers; the name or date of an exam that is not ready. The marks route sends only hashes. `ready-results.ts` joins `READERS`, and both routes join `STAFF` (the marks also need the grades) in `answer-secrecy.test.ts`. Nothing goes to WhatsApp before the tap. No audit entries (D1).

## 11. New texts

All in `ar.ts` (`readyResults`). Not in the requirements: "المادة", "الصفوف", "الفصل", "العام الأكاديمي" (PDF), "عرض", "عرض ملف الإجابات", "العودة إلى النتائج الجاهزة", "عرض الرسالة", "كل الصفوف", "كل المواد", "النصفي والنهائي".

## 12. At the same moment

| What | Result |
|------|--------|
| A grade, name or question changes while a message or PDF is read | All from before or all from after (D3) |
| It changes after that | The page replaces it within 60 s |
| The exam is cancelled while its page is open | "نتائج هذا الامتحان غير جاهزة", message and file go away |
| Two admins open the same PDF | Two independent files |

Reading takes no locks, so it never stops a change.

## 13. Tests

**Run by the reviewer on the joined code, all passed** (computer busy with other work, Node 26.3.1):

| Test | Result |
|------|--------|
| Names against a second program in Python, random data, seeds 1 to 3 with 1,000 students before the corrections of §5; seeds 1 and 4 with 600 after them | 0 differences, 4,069 to 4,966 names with 1,000 |
| Rules of Requirement 2, notes, filters, marks, refusals, capital letters, 0 and 500 students with full marks | 13 tests |
| One state while another connection changes everything | 150 reads, no mix |
| Page of 20 exams with 3,255 enrollments | 0.1 to 0.3 s; marks 0.3 s |
| PDF with 200 questions | Typical 0.7 to 1.6 s, 50 pages. Longest texts 3 to 6.4 s, 283 pages, all complete. All full of Quran text 7 to 11 s |
| Nothing outside of a page: words of 2,000 letters, 100 lines with each kind of line end | Failed before, passed now |
| No network: all connections forbidden by the system | The file is made |
| Built site in Chromium with the real CSP | Preview, copy with and without HTTPS, share window (simulated), saved file and its name, replaced data (28 s), logout, roles, 360 px |

**Not tested:** a real iPhone or Android phone and WhatsApp (6.8), Safari and Firefox, the real share window, the Linux build of Typst (its file needs only an old glibc, but Docker was not running), Node 24, the hosting, the dashboard link, the seed of 6.9 in the real seed file.

**For the tasks:** the tests of the rules, names, PDF and one state, the permission matrix, the secrecy lists, end-to-end at 360 px, then 6.8 with the owner.

## 14. Changes in earlier specs

| Spec | Change |
|------|--------|
| BL | `pdf.ts`: `count` and `pageAt(n)`. `attachment(name, simpleName)` |
| FA | Dashboard link (the icon `results` exists), permission scan. `next.config.ts` needs no change: the site never imports the compiler |
| QE | `QuestionText.tsx` uses `needsQuranFont` from `font.ts`. `READERS` and `STAFF` |
| ET | `ExamLink` exists with its own copying, which fails without HTTPS. It uses `lib/share` and `components/share/share.ts` then |
| GR | The hook "the grade changed" of GR §17 is not needed |

## 15. Risks, open points, build order

| Point | Answer |
|-------|--------|
| Typst is a native program, 46 MB on this Mac, 52 MB on Linux | Checked on npm: name, 0.7.0 is `latest`, Apache-2.0, no install scripts, no known holes, ready files for Linux x64 and arm64 (glibc and musl), Mac and Windows. One maintainer: the version is fixed. The host must allow native programs and processes. Test on the server first |
| The compiler can load packages of Typst from the internet | Only when a template imports one. Ours imports nothing, and texts are data. Tried: a question with `#import` stays a text, and no connection was opened |
| Is there a way without a new package? | No equal one. Printing in the browser gives no file to share (4.13). Pictures of pages have no fonts inside (4.5). Own code would need shaping, two directions and font cutting. Chromium is a much larger package |
| The template, program and fonts are read from `src/lib/ready-results` | This folder must be on the server |
| Fonts | The official TTF files with their licences: `ibm-plex-sans-arabic.zip` of the IBM/plex release 1.1.0, `ScheherazadeNew-4.500.zip` of silnrsi (SHA-512 checked). They are in `src/lib/ready-results/fonts` |
| A slow server needs more than 15 s for 200 questions full of Quran text | Not real: an exam of 800,000 characters. Measure on the server |
| 5.4 after a correction of only a text | The note also appears. Safest reading: rather one note too many |
| A moved admin grade counts in the new class, also when the old exam is not released yet | As 2.3 and 2.5 say. Admin entered it and sees the preview |

No question for the owner is needed.

**Build order:** 1. `font.ts`, `lib/share`, `components/share`. 2. Queries, `full-marks`, `message`, `view` with the second program. 3. Typst, template, program, route. 4. Pages, `ResultsWatch`. 5. pdfjs extension and preview. 6. Permissions, secrecy lists, seed, end-to-end. 7. Real phones (6.8).

## 16. Requirements coverage

| Requirement | Criterion → section |
|---|---|
| 1 | 1.1, 1.2 → 8; 1.3 → 3; 1.4, 1.5 → 8; 1.6 → 1; 1.7 → 3, 10; 1.8 → 3; 1.9 → 8 |
| 2 | 2.1 → 3; 2.2 to 2.4 → 4; 2.5 to 2.7 → 3; 2.8, 2.9 → 4 |
| 3 | 3.1 to 3.3 → 4; 3.4, 3.5 → 8; 3.6 to 3.11 → 7; 3.12 → 10 |
| 4 | 4.1 to 4.3 → 6.2; 4.4 → 10; 4.5, 4.6 → 6.2; 4.7 → 6.1; 4.8 → 6.2; 4.9 → 13; 4.10 → 6.3; 4.11 → 8; 4.12 → 6.4; 4.13, 4.14 → 7; 4.15 → 6.3 |
| 5 | 5.1 → 1; 5.2 → 1, 12; 5.3, 5.4 → 5; 5.5 → 3; 5.6 → 12; 5.7 → 1 |
| 6 | 6.1 to 6.3 → 9; 6.4 → 1, 9; 6.5 → 9; 6.6 → 5, 6.3; 6.7 → 6.1, 6.3; 6.8 → 13; 6.9 → 13 |

A script checked that all 61 criteria appear once and that every section exists.

## 17. What the review changed

| # | Seriousness | Problem | Now |
|---|---|---------|-----|
| 1 | Serious | About 95 MB stayed in the site for each PDF, with questions and answers | §6.1, a process |
| 2 | Medium | Long words and questions with other line ends ran out of the page (4.8) | §6.2 |
| 3 | Medium | A sign in a class name stopped the PDF for ever and named question 1 | §6.1 |
| 4 | Medium | No note of 5.4 for moved grades | §5 |
| 5 | Low | A class ID in capital letters: "الصفحة غير موجودة" | §3 |
| 6 | Low | Only one route was in the secrecy list; text file outside `ar.ts`; converted fonts; names that changed in other specs | §2, §10, §15 |
