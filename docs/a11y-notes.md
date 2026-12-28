# Notes of the branch lane/a11y (screen reader and keyboard), 2026-12-28

For the next agent. The project manager decides whether this file stays.

## Not done

- Browser tests in the Safari engine (`accessibility.spec exam-taking.spec --project=webkit`): 17 passed, 3 failed, all 3 in
  `accessibility.spec`. The same files pass with `--project=mobile`. The causes are not studied, and it is not known
  whether 1 and 3 also failed before this branch:
  1. "the checks find a fault when there is one": `lowContrast` finds nothing where it must find `2.85: x`. So in this
     engine the contrast check may see nothing, and its other passes prove nothing about contrast.
  2. "pages of STUDENT", `/student/exams`: two links "متابعة الامتحان" to two different exams have the same name. The new check
     `badStructure` found it. Probably a real fault of the page that shows only with two open attempts: give the link the name of its exam.
  3. "the academic pages with long names, long lists and dialogs": over the limit of 30 seconds, at line 421. Slow or stuck: not known.
- The `journey-*` browser tests did not run after the names of links and buttons changed.
- Integration tests: only `practice/forms`, `practice/pages-reports`, `ready-results/pages`, `grades/pages-lists`,
  `grades/pages-recitations` and `academics/pages*` ran, and most of them before the last commits.
- A last crawl after the fix of the filters of the lectures (only that page was measured again).

## Small faults that are not fixed

- `/admin/exams/[id]/questions/add`: exams to copy from have the same name. `lane/look` shows their classes: check after the merge.
- `/admin/accounts`: two people with the same name have buttons and links with the same name.
- `/admin/grades/release`: a student who is not ready in two subjects has the same checkbox name twice. The list around it has a name now.
- After "next" on the last page of a list the link is gone, and the keyboard is probably at the start of the page (not tested).
- The table in `CorrectQuestion` has headers but no name.
- Book reader: on a large screen "next page" scrolls to the top, so the button with the focus is out of sight until the next Tab.
  Its shortcuts + - = work on the whole page and cannot be turned off (WCAG 2.1.4).

## For the owner

- Books are scanned pictures. A screen reader says only "صفحة 3 من 100". A blind student cannot read them on the site.
  Recommendation: ask whether there are such students, and then offer a text version of their books.

## Only a real phone can show (VoiceOver and TalkBack)

1. Search in a list: is the number of results said?
2. Save attendance or a new subject: is the saved message said?
3. In an exam: touch the clock (it says minutes), and wait for the warnings at 10, 5 and 1 minutes.
4. "إرسال الإجابات" with a missing answer: is their number said when the question opens? Where is the focus after "رجوع"?
5. Are dates, times, phone numbers, `****1234`, and a question with Quran signs read right?

## Merge with lane/look

Conflicts with the changes of this branch: `ResultsForm`, `SubjectList`, `IntroForm`. Keep both sides: `useFocusMistake` and
`studentsRequired` of `lane/look`, and `RadioGroup`, `announceSaved` and the status line that is always there of this branch.
`TextLink` is the same in both.
