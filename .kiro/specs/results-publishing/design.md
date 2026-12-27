# Design Document

**Status:** draft, 2026-12-27. Written in a hurry before a shutdown; the prototype is complete and was run. Requirements: [requirements.md](requirements.md) (61 criteria). Builds on `foundation-auth` (FA), `academic-structure` (AS), `books-library` (BL), `question-bank-exams` (QE), `exam-taking` (ET) and `grades` (GR).

**Still missing in this document**

- The coverage table (§16) was written by hand. No script has checked it.
- SQL and long code are not copied here. They are in `prototype/`, with comments.
- After the last change (font rule of §6.2) only the message and PDF tests ran again, not the build and the browser script.
- No review of the finished document.

Numbers such as 3.6 are criteria. "§6" is a section of this document. The code in `prototype/` was type-checked and run on PostgreSQL 16 with Prisma 7.10.1 and Next.js 16.5.3. §13 says what was tested and what was not.

## 1. Key decisions

| # | Decision | Reason |
|---|----------|--------|
| D1 | No table, no column, no migration, no audit entry | 5.7: this spec changes no data. Everything is calculated at each request, so it is never old |
| D2 | "Released" is only `isReleased(now)` of QE §7.1, inside every query. The grade is only `gradeInUse()` of GR §3.3 | One definition for all specs. No own condition about dates, no second calculation |
| D3 | Every page, message and PDF reads in one transaction: `RepeatableRead` and `SET TRANSACTION READ ONLY` | 5.2 and 5.7. The database itself refuses a write |
| D4 | The PDF is made by Typst (`@myriaddreamin/typst-ts-node-compiler` 0.7.0, Apache-2.0) in a worker thread, and never stored | Tested: Arabic, tashkeel, Quran marks and numbers are right. `pdfkit` wrote 12.5 as "5.21" and mixed the word order. Chromium would need a whole browser on the server |
| D5 | Export as PDF/A-2u | Fonts are inside, and a sign without a shape is an error, never an empty box (4.5, 4.7) |
| D6 | The page asks every 30 s for short marks (hashes) and loads itself again only when one differs | 5.3 within 60 s, without loading everything each time |
| D7 | The note of 5.4 is derived from saved times, not stored | No hook in `grades` is needed |
| D8 | The preview uses pdfjs of the books reader | 4.12, and no new viewer |

## 2. Files

```
src/lib/ready-results/     # index, view (reads), full-marks, message, answers (pure), answers-pdf, answers-worker.mjs, answers.typ, file-name, fonts/*.ttf
src/lib/share/index.ts     # whatsAppAddress, also for ExamLink (ET 17.2)
src/lib/question-bank/font.ts        # needsQuranFont, moved out of QuestionText.tsx
src/lib/db/queries/ready-results.ts  # The only SQL of this spec
src/lib/i18n/messages/ready-results.ts
src/components/share/      # share.ts (copy, share window, save), ShareText
src/components/ready-results/        # ReadyExam, AnswersFile, AnswersPages, ResultsWatch, ReplacedNote
src/app/admin/ready-results/page.tsx and [examId]/page.tsx
src/app/api/ready-results/[examId]/answers/route.ts and marks/route.ts
```

`ClassName.tsx` of the prototype is only a copy; the site has it in `components/academics`.

## 3. Data and SQL

All in `prototype/src/lib/db/queries/ready-results.ts`.

| Function | Gives |
|----------|-------|
| `countReady`, `findReady` | Midterms and finals that are released, latest end first, with filters; number of students with an open makeup exam (1.8) |
| `findReadyClasses` | Classes that the offering serves, and other classes through which a student takes it (1.3). `serves` tells them apart |
| `findReadyStudents` | Enrollments that did not end, without mistake, account not deactivated (2.6). The class is the one of the membership, so a transferred student is only in the new class (2.5) |
| `lastGradeChanges` | For 5.4, see §5 |
| `answerVersions` | Hash of question IDs and versions. A version never changes, so an equal hash means equal content |
| `findAnswers` | Texts, options and the place of the correct option |
| `readyChoices` | Filter choices, only from ready exams (1.7) |
| `isMidtermOrFinal` | Chooses between the two texts of 6.5 |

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
answersPdf(data): Promise<{ bytes } | { unknownSignIn: number }>
getReadyResults(rawQuery, now?): Promise<ReadyPage>
getReadyExam(examId, classId, now?): Promise<ExamView | 'NOT_READY' | 'NOT_FOUND'>
getMarks(examIds, classId, now?): Promise<Record<string, string>>
getAnswers(examId, now?): Promise<{ data; subject; type; year } | 'NOT_READY' | 'NOT_FOUND'>
```

**Full marks:** an exam without points gives nobody; a missing exam does not count; points and total are compared as exact fractions. While an own makeup exam is open, only an admin grade counts.

**Message:** each line with text starts with U+200F, LF, digits 0123 in class and subject, names cleaned with `normalizeName`, sorted with `Intl.Collator('ar')`. `[class]` is only the name of the class. The page shows study year and academic year beside it.

**Link:** an Arabic letter needs 6 characters in an address. A message without names already has 820, and 7 names of five words fit. Longer lists use the share window (3.7).

## 5. Always current

- `mark` is a hash of everything shown about an exam. `answersMark` is a hash of the content of the PDF only.
- `ResultsWatch` asks `GET /api/ready-results/marks?exam=…&class=…` every 30 s while visible, when admin returns, and after a logout in another tab. A different mark → `router.refresh()`. A failed request changes nothing. A redirect opens the login.
- `AnswersFile` has `answersMark` as its key: an old file disappears at once, before the new one is loaded. `ReplacedNote` shows the text of 5.3.
- **Note of 5.4:** the latest time after the release of: an entered grade (`saved_at`); a later `USED` row with another result; the end of a makeup exam with an attempt; `corrected_at` when a student of the class has a result from the exam. The first `USED` row does not count, because it only writes down what was there.

## 6. Answers PDF

### 6.1 Making it

`getAnswers` reads, then the worker makes the file outside the transaction. Limit 30 s. Texts go in as JSON data, so nothing in a question is ever a command. On an unknown sign, each question is tried alone to find its number (4.7). Errors carry no text of a question.

### 6.2 Layout

- A4, right to left, "صفحة 1 من 13" at the bottom. Only served classes are named; without any class the line is left out.
- Font for the whole question by `needsQuranFont`, the rule of `QuestionText.tsx` (Quran marks, or a hadith in « » with tashkeel).
- Direction for each text as `dir="auto"`: the first letter decides, without a letter left to right. The year has U+2066 and U+2069 around it, or it would read 2027-2026.
- A question stays on one page. Only long ones are measured, and may break when they are higher than a page.

### 6.3 Route

`GET /api/ready-results/[examId]/answers`: `private, no-store`, name by BL `downloadName` and `attachment`. Refusals are one Arabic sentence as plain text: 404 not found, 409 not ready, 422 unknown sign, 500 failed. The log has only the exam ID.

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

Browsers offer the share window only with HTTPS. In the local network without it, the fallbacks work.

## 8. Pages

- `/admin/ready-results`: three filters, 20 exams for each page, one card for each exam: notes, link "عرض ملف الإجابات", one message for each class inside `<details>`, open when a class is chosen.
- `/admin/ready-results/[examId]?class=`: one card, with the PDF. Only here a PDF is loaded (4.11).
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

Correct answers and names before the release; grades, points, difficulty, phone and ID numbers; the name or date of an exam that is not ready. The marks route sends only hashes. `ready-results.ts` joins `READERS` and the PDF route joins `STAFF` in `answer-secrecy.test.ts`. Nothing goes to WhatsApp before the tap. No audit entries (D1).

## 11. New texts

All in `prototype/src/lib/i18n/messages/ready-results.ts`. Not in the requirements: "المادة", "الصفوف", "الفصل", "العام الأكاديمي" (PDF), "عرض", "عرض ملف الإجابات", "كل النتائج الجاهزة", "عرض الرسالة", "كل الصفوف", "كل المواد", "النصفي والنهائي".

## 12. At the same moment

| What | Result |
|------|--------|
| A grade, name or question changes while a message or PDF is read | All from before or all from after (D3) |
| It changes after that | The page replaces it within 60 s |
| The exam is cancelled while its page is open | "نتائج هذا الامتحان غير جاهزة", message and file go away |
| Two admins open the same PDF | Two independent files |

Reading takes no locks, so it never stops a change.

## 13. Tests

**Run, all passed** (computer busy with other work, Node 26.3.1):

| Test | Result |
|------|--------|
| Names against a second program in Python, random data, seeds 1 to 3 with 1,000 students and seed 1 with 1,500 | 0 differences, 4,069 to 6,982 names |
| Rules of Requirement 2, notes, filters, marks, refusals | 11 tests |
| One state while another connection changes everything | 150 reads, no mix |
| Page of 20 exams with 2,017 to 2,699 enrollments | 0.1 to 2.2 s; marks 0.3 to 1.3 s |
| PDF with 200 questions | Typical 0.6 to 0.8 s, 50 pages. Longest texts 5.2 to 8.9 s, 283 pages, all complete |
| Built site in Chromium with the real CSP | Preview, copy with and without HTTPS, share window (simulated), saved file and its name, replaced data (29 s), logout, roles, 360 px |

**Not tested:** a real iPhone or Android phone and WhatsApp (6.8), Safari and Firefox, the real share window, the Linux build of Typst, Node 24, the hosting, the dashboard link, the seed of 6.9 in the real seed file.

**For the tasks:** the tests of `prototype/tests/ready`, the permission matrix, the secrecy lists, end-to-end at 360 px, then 6.8 with the owner.

## 14. Changes in earlier specs

`prototype/earlier-specs.patch` has the first three.

| Spec | Change |
|------|--------|
| BL | `pdf.ts`: `count` and `pageAt(n)`. `attachment(name, simpleName)` |
| FA | `serverExternalPackages` in `next.config.ts`, or the build fails. Dashboard link, permission scan |
| QE | `QuestionText.tsx` uses `needsQuranFont` from `font.ts`. `READERS` and `STAFF` |
| ET | `ExamLink` uses `lib/share` and `components/share/share.ts`. `examResultsOf` is needed (GR §19) |
| GR | The hook "the grade changed" of GR §17 is not needed |

## 15. Risks, open points, build order

| Point | Answer |
|-------|--------|
| Typst is a native program, 44 MB on this Mac | Install on the server with its optional packages, and test the Linux build first |
| Template and fonts are read from `src/lib/ready-results` | This folder must be on the server |
| Memory, about 316 MB measured for the longest file | Only admin makes files. If the server is small, make one after another |
| The TTF fonts of the prototype were converted from the WOFF2 files | Take the official TTF files |
| 5.4 after a correction of only a text | The note also appears. Safest reading: rather one note too many |
| A moved grade changes in the old offering | No note of 5.4, but the message is right and 5.3 works |

No question for the owner is needed.

**Build order:** 1. `font.ts`, `lib/share`, `components/share`. 2. Queries, `full-marks`, `message`, `view` with the second program. 3. Typst, template, worker, route. 4. Pages, `ResultsWatch`. 5. pdfjs extension and preview. 6. Permissions, secrecy lists, seed, end-to-end. 7. Real phones (6.8).

## 16. Requirements coverage

| Requirement | Criterion → section |
|---|---|
| 1 | 1.1, 1.2 → 8; 1.3 → 3; 1.4, 1.5 → 8; 1.6 → 1; 1.7 → 3, 10; 1.8 → 3; 1.9 → 8 |
| 2 | 2.1 → 3; 2.2 to 2.4 → 4; 2.5 to 2.7 → 3; 2.8, 2.9 → 4 |
| 3 | 3.1 to 3.3 → 4; 3.4, 3.5 → 8; 3.6 to 3.11 → 7; 3.12 → 10 |
| 4 | 4.1 to 4.3 → 6.2; 4.4 → 10; 4.5, 4.6 → 6.2; 4.7 → 6.1; 4.8 → 6.2; 4.9 → 13; 4.10 → 6.3; 4.11 → 8; 4.12 → 6.4; 4.13, 4.14 → 7; 4.15 → 6.3 |
| 5 | 5.1 → 1; 5.2 → 1, 12; 5.3, 5.4 → 5; 5.5 → 3; 5.6 → 12; 5.7 → 1 |
| 6 | 6.1 to 6.3 → 9; 6.4 → 1, 9; 6.5 → 9; 6.6 → 5, 6.3; 6.7 → 6.1, 6.3; 6.8 → 13; 6.9 → 13 |
