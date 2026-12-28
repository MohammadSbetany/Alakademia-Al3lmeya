# What waits for the owner

One list, in the order that saves the most time. Tick a line when it is done. Nothing here blocks the work on the site, except the last part.

## 1. Try the site on your phones (one session)

- [ ] [phone-test.md](phone-test.md): 57 steps for iPhone and Android, with the start commands. It covers the phone tasks of all specs.

Two more things only a real phone shows. On an iPhone set to Arabic: open any form with a date and look whether the date reads in the right order (a fault of Safari was corrected, and only tried in a test browser). If somebody in the academy uses a screen reader (VoiceOver, TalkBack): the number of results after a search, «تم الحفظ» after a save, and the clock of an exam with its warnings at 10, 5 and 1 minutes should be spoken.

## 2. Read the Arabic

- [x] [arabic-wording-questions.md](arabic-wording-questions.md): 24 questions about the choice of words. Answered: all as recommended.
- [ ] [arabic-texts-to-review.md](arabic-texts-to-review.md): every text that we wrote ourselves (more than 500). Change only what is wrong. Everything else counts as accepted.
- [ ] [user-guide/](user-guide/): the guides for admin, teacher and student, and [the notes about them](user-guide/notes-for-owner.md). The student guide needs the address of the site before it is sent.
- [x] Three small questions of taste from the second proofreading. Answered: the first choice stays, as it is in the site now:
  1. The new sentences with a date and a time read «بتاريخ {date} في {time}» (before: «في {date} في {time}»). Good?
  2. When practice is closed because of an open exam: «يعود التدريب بتاريخ … في …», or «ينتهي بتاريخ … في …، ثم يعود التدريب»?
  3. In the summary of the last release: «لم تنتهِ السنة الدراسية لأي طالب في هذا الإصدار», or «… بعد هذا الإصدار»?

## 3. Decisions about the product

**All answered on 2026-12-28.** Question 1: no contact on the login page. Question 14: no blind students. All others: as recommended. The exact answers are in [project-manager.md](project-manager.md); the table stays for the reasons.

| # | Question | Recommendation |
|---|----------|----------------|
| 1 | The login page has no way to reach the administration. Should it show a short line, for example a phone number or "تواصل مع إدارة الأكاديمية"? | Yes, one line of text that admin can change. Tell me the text |
| 2 | A student can report a wrong question only in practice exams, not in a real exam. Add the report button to the result of a real exam, after the release? | Yes, after the release only. During the exam it would disturb **Built, waits on a branch: your yes puts it in.** |
| 3 | Admin continues after a warning, and the site saves this in the history. No page shows all of these together. Add a simple list for admin? | Yes, a read-only list with a filter by date **Built, waits on a branch: your yes puts it in.** |
| 4 | A second admin can only be created with a command on the server. Add a button for admin on the accounts page? | Yes, with a warning dialog. The last admin can still not be removed |
| 5 | «علاماتي» is a card on the main page of the student, not in the bar at the bottom. Put it into the bar? | Yes: grades are what students look for most **Built, waits on a branch: your yes puts it in.** |
| 6 | A student who left a subject can still start practice exams in it. Keep this? | Keep it. The practice harms nobody, and the student may return |
| 7 | After a transfer, a student with a full mark from the old class can appear in the full-marks message of the new class before the old exam is released there. Admin sees the message before sharing it | Keep it, as designed |
| 8 | Before admin changes a phone or ID number for somebody who calls: how does admin know who is calling? The guide says only: ask for the number, never read the saved one aloud | Add one sentence to the admin guide: change it only for a person you know, or face to face **Built, waits on a branch: your yes puts it in.** |
| 9 | The guides speak in the plural (افتحوا), the site mostly in the singular (اختر) | Fine as it is: both are correct, and the guides read warmer |
| 10 | Your rule locks an internet address for 15 minutes after 200 wrong logins. In a school, all students share one address. Measured with 500 students: 225 wrong tries kept 56 students outside. Who is logged in already is not affected | Keep the rule. Before an exam in one room, students log in the day before, with «تذكرني». The deployment guide says so; add one sentence to the admin guide. Change the number only if exams in one room become normal **Built, waits on a branch: your yes puts it in.** |
| 11 | When admin adds a subject to a new class, and another class has the same subject in that semester, the site chooses «مقرر موجود» by itself. The two classes then share one teacher, the lectures and the exams. Admin may not notice it | Start with «مقرر جديد». A wrong «مقرر جديد» is seen at once; a shared offering by mistake mixes exams and teachers **Built, waits on a branch: your yes puts it in.** |
| 12 | Admin creates every account alone: name, phone number, ID number, one by one. With some hundred students this takes hours at the start | Add a page for admin: paste many lines from a spreadsheet (name, phone number, ID number), see a preview with the wrong lines marked, then create all. No file upload and no new package. **It is built and tested on the branch `lane/bulk-accounts`, and comes into the site when you say yes.** To know: which ID numbers exist already is shown only after the creation, not in the preview, so that a stolen admin login cannot test 300 guesses at once; accounts cannot be deleted later, only deactivated, so read the preview before you confirm |
| 13 | Admin cannot save an ID number that is not 9 digits, or a phone number that does not start with 05, +970 or +972. So a student with a Jordanian phone number or with a passport cannot get an account | Let admin continue after a warning, like every other rule. **Built, waits on a branch: your yes puts it in.** How it works: a phone of another country is typed with `+` and the country code; an ID number may have 6 to 20 digits or English letters (a passport). Admin sees a warning and continues. To know: these people type the `+` and the letters at every login (the login page has a small button «الرقم فيه حروف» for the letter keyboard); the shortest number is 6 characters, also for admin, because a 4-digit number could be guessed in about 5 days |
| 14 | Books are scanned pictures, so a screen reader cannot read them. Are there blind students in the academy? | If yes: offer a text version of each book for them. If no: nothing to do |
| 15 | A class, a subject or an academic year that admin created by mistake cannot be removed. It can only be renamed, so an empty class stays in the lists for ever | Let admin delete it while it is completely empty (no student, lecture, exam or book was ever in it). Everything with history stays, as your rule says. **Built, waits on a branch: your yes puts it in.** To know: "empty" is strict. A class that ever got a subject cannot be deleted, because each subject gets its two exams at once; admin renames and reuses it. The database itself refuses a delete of anything that is not empty |

**The site against your own words.** An agent compared the site with every promise in your brief and your answers: 273 promises, 237 done as written, 10 done a little differently (each for a reason), 19 where the site does more than you asked, 2 that wait for you (the phone test, the host), and 5 places where two of your own answers disagree (the site follows the newer one). The whole table is [brief-check-notes.md](brief-check-notes.md). Questions 13 and 15 come from it.

## 4. Ideas from the look at every page

**Answered on 2026-12-28: yes to all.** Not faults: the pages work. The pictures are in the folder `samples/look-shots/` of the project (not in Git).

| # | What was seen | Recommendation |
|---|---------------|----------------|
| 1 | The main page of a teacher shows nothing about the lecture of today (`teacher-dashboard.png`) | Show today's lectures at the top, with the button for the attendance **Built, waits on a branch: your yes puts it in.** Pictures before and after: `dashboards/` |
| 2 | The main page of a student shows no next lecture and no open exam (`student-dashboard.png`) | Show both at the top **Built, waits on a branch: your yes puts it in.** Pictures before and after: `dashboards/` |
| 3 | The main page of admin has 19 cards, and the work of today is far down (`admin-dashboard.png`) | Put "needs you today" at the top, and group the other cards **Built, waits on a branch: your yes puts it in.** Pictures before and after: `dashboards/` |
| 4 | Dialogs say «تأكيد» in place of the action (`admin-question-hide-dlg.png`) | Name the action on the button, for example «إخفاء السؤال». **Done.** |
| 5 | A makeup request is offered for an exam that is still open or in the future (`s1-makeup-form.png`) | Offer it only after the student missed the exam. Check the rule of spec 7 first. **Checked, stays as it is:** your rule allows a request from the day the exam is published, so a student who knows about a journey or an operation can ask early |
| 6 | Dates use both «في» and «،» before the time; some links back lack «العودة إلى» | One form everywhere. **Done:** «{date} في {time}» and «العودة إلى …» |
| 7 | On a computer the accounts are a long list of cards (`desktop/accounts-list.png`) | A real table on a computer, cards on a phone. **Done.** Pictures before and after: `desktop-ideas/` |
| 8 | On a computer the exams are cards, so admin cannot compare them (`desktop/exams-cards.png`) | A table with subject, class, dates and state. **Done.** Pictures before and after: `desktop-ideas/` |
| 9 | On a computer subjects, books, lectures and exams are reached only from the main page (`desktop/admin-dashboard-and-navigation.png`) | More links in the header on a computer. **Done.** Pictures before and after: `desktop-ideas/` |
| 10 | Each student card of a class has up to five buttons (`desktop/class-student-cards.png`) | One «إجراءات» menu for each student, so a class of 30 can be read. **Done.** Pictures before and after: `desktop-ideas/` |
| 11 | There is no sheet to print for a class (`desktop/print-attendance.png`) | A print page with the names and empty boxes for attendance or signatures. **Done.** Pictures before and after: `desktop-ideas/` |
| 12 | A page of a book is higher than a laptop screen (`desktop/book-reader.png`) | A «صفحة كاملة» button that fits the page to the height. **Done.** Pictures before and after: `desktop-ideas/` |

## 5. Later, before the real site

- [ ] Choose the host. Then [deployment.md](deployment.md) (spec 11, task 27) and [incident-plan.md](incident-plan.md).
- [ ] Room on the host. Measured with the data of four years (1,000 students): the database is about 2.2 GB, and all kept backups together need about 28 GB (about 17 GB if hourly copies are kept for 1 day and not 3). The books come on top. Choose a plan with this room, and give PostgreSQL 1 GB of `shared_buffers` ([deployment.md](deployment.md) has the details).
- [ ] Give the site a domain name of its own (for example `academy-name.org`). If the host only gives a name under a shared domain (for example `name.some-host.com`), tell me before the start: the login cookie then needs another name, so that another site under that domain cannot plant a session.
- [ ] On the chosen server, before the first real exam: `npm run measure:exam` (6 minutes, [deployment.md](deployment.md), "The speed of an exam"). It plays 500 students and says if the server is fast enough.
- [ ] Create your own admin account on the real site (spec 1, task 37).
- [ ] Real scans of the academy's books, to try the upload with them (spec 3, task 47). Optional.
