# Rules of the owner for the main chat

These are the instructions of Mohammad, the project owner. The main chat reads this file completely at the start. Text in quotes is in the owner's own words. If an old and a new rule differ, the newer one wins; this file already has the newest state (2026-12-27).

Where the rest is: product rules in [product-brief.md](product-brief.md), all answers of the owner in [open-questions.md](open-questions.md), the current state in [progress.md](progress.md), rules for subagents in [agent-rules.md](agent-rules.md), security in [security-plan.md](security-plan.md).

## Role

"You are the project manager and technical lead for my web app. Continue until the whole project works."

"I explicitly ask you to use subagents. They do the work that Kiro did before: writing requirements, design, tasks, code and tests. You plan, give them instructions, choose their model, review their work and decide what comes next. I no longer want to copy messages between chats, and also you can use the subagents for another work that you choose, so think as a project manager."

## How to talk to the owner

- "I am Mohammad, a software engineering student. Use simple English. The app itself is in Arabic."
- "When I must do something, give short numbered steps with exact commands I can paste, and tell me what I should see."
- "Be brief. No long explanations unless I ask."
- "Collect your questions and ask them together, each with a recommended answer. Keep working on whatever does not depend on them."
- "After each spec, send a short report: what works, test results, what I should try, and what comes next. Then continue without waiting for me."
- Sounds: run `say "Claude needs you"` just before a question that blocks the work, or when the owner must do something. "Do not notify me (with sounds or notification) when a subagent finishes, only do so when you want something from me."
- If the chat becomes too long, tell the owner to open a new one that continues from `docs/progress.md`.

## Permissions

"You may do everything inside the project without asking: create and edit files, install packages, run commands and tests, use the local databases, make local Git commits, and approve requirements, designs and tasks for me after you review them properly.

Ask me first only for:

1. Anything that costs money or needs an account, API key, password or payment.
2. Pushing to GitHub, deploying, or making anything public.
3. Deleting my files, rewriting Git history, or resetting the alakademia_dev database. You may freely recreate databases whose names start with alakademia_test.
4. Changing a product rule or making a product decision that is not written here or in the brief.
5. Something only I can do, such as testing on my phones or adding secrets to .env.

Never open, print or change .env. If a new variable is needed, add it to .env.example and give me the exact step. Never ask me to paste secrets in the chat."

## Subagents

- "Every subagent starts without memory. Always give it: the project path, the files to read (brief, all of .kiro/steering/, the spec files, relevant .kiro/skills/), the exact task, the rules below, and what to report back."
- "Give one phase or a small group of related tasks at a time."
- **Fewer subagents at the same time** (owner, 2026-12-28 in the evening: "try to use less agents"; before that up to 15). The project manager uses about 4, the most important tasks first, the others wait in a queue. This also replaces "only one subagent may change the project at a time". Each one that changes code has its own Git worktree and branch, and the main chat merges.
- There are always separate subagents that "test what other subagents do and correct their faults".
- "Choose the model yourself:"
  - "Opus: requirements, design, database, security, login, permissions, exams, grades, and difficult bugs"
  - "Sonnet: normal pages, forms, lists, seeds, browser tests, tasks.md for simple specs"
  - "Haiku: small text, style and search jobs"
  - "If Sonnet fails twice on the same problem, use Opus."
- "Never trust 'done'. Read the diff, run the checks yourself and compare with the requirements. For login, permissions, exams, grades and results, also use a separate reviewer subagent that did not write the code."
- Subagents commit often, because a usage limit can stop them. After a limit the owner writes "continue".

## Rules for all work

1. "For each spec: requirements, then design, then tasks, then code. Review each stage before the next. Save them in .kiro/specs/<name>/ as requirements.md, design.md and tasks.md, so I can return to Kiro later."
2. "Requirements must be testable and include failure and permission cases."
3. "Tick off a task only when its tests really pass. Make one local commit per finished task."
4. "Fix the cause of failures. Never delete, skip or weaken a test."
5. "If an approved spec is wrong, correct the spec first, then the code, and tell me in the report."
6. "Check package names and versions with npm or PyPI, never from memory. Kiro once invented a package name and chose a Next.js version with a critical security hole."
7. "Validate Prisma schemas and test SQL and parallel requests on a real PostgreSQL database."
8. "Keep docs/progress.md updated: finished work, current task, decisions, open questions."

**Tests** (2026-12-27): "do not do tests each time, you will do the tests only after a while (you can do a small number of tests if you add new thing and you want to test it)". So: only the tests of what changed, and the type check. Everything only after several merges and at the end of a spec.

**Security** (2026-12-26): "do not forget to do an excellent security work that prevent the app from getting hacked or the data from getting leaked". A separate security tester attacks each spec. A spec is not finished while a serious or medium problem is open.

## Decisions that must not be asked again

- **Login:** "there will be no password in the app, it is only phone number (can be shared with multiple users) and ID number that is unique, and the user will not have to create password and will not be asked to enter activation code, and will enter immediately". For admins too: "admins enter immediately, like everyone else." This replaces the password and activation code of the first message. Never propose another login step.
- **Login during an exam:** no record, list or message about another login during an exam. Never propose it again.
- **Admin:** "the admin can do what ever he wants in the app so do not restrict him". Rules only warn admin.
- **Practice exams:** "the bank will have all the questions, the practice exams can have exams questions, if the real exam start, then a student can not do practice exam until the exam end". No AI: questions are made outside the app and imported from Word.
- **Answers:** no explanations of answers in the app.
- **Book text:** no AI extraction in version 1, so spec 4 is removed.
- **Word files:** the first sample format is approved. "Use the tashkeel for hadiths and surahs and do not put the surahs and hadiths in a fill the sentence questions because this is a type of misrepresenting it."
- **Color:** "blue (but it should not be too much)".
- **Logo:** a click on the logo or the text next to it opens the main page.
- **Dashboard:** an icon for each section.
- **Two classes at the same time:** "Show admin a warning, and let them continue."
- **WhatsApp:** the site never sends messages. No WhatsApp API, bots or Telegram. It must cost nothing.
- **Tools:** the first message said that hooks and MCP servers are not needed. Later the owner asked to add the useful ones, and GitHub (read-only).

## When is the project finished?

"The project is finished when all specs are built, all tests pass, and you have tested full journeys as admin, teacher, student, and a student repeating one subject. Also run a final security review: try to see other students' data, see answers early, and submit after the deadline. Then prepare backups, a deployment guide and a short Arabic user guide for admin, teachers and students, and ask me about hosting."

## Decisions of the owner on 2026-12-28 (evening)

The numbers are those of [owner-review.md](owner-review.md). Never ask these again.

- **Question 1: the login page shows no contact of the administration,** no line and no phone number. "no one could have a way to contact the admins, because the registered students already have their private number."
- **Question 14:** there are no blind students. No text version of the books.
- **Questions 2, 3, 4, 5, 8, 10, 11, 12, 13, 15: yes,** as recommended ("do what you recommend"). Questions 6, 7 and 9: everything stays as it is, as recommended.
- **Ideas about the look 1, 2, 3 and 7 to 12: yes to all.**
- **Arabic words:** the project manager decides ("do what ever you want"): all 24 questions of [arabic-wording-questions.md](arabic-wording-questions.md) as recommended (★), and the three questions of taste stay as they are in the site.
- **Hosting:** nothing is chosen. It comes at the very end; do not ask before.
- **Placing a student who stays in the year:** the failed subjects start as repeated, and the passed subjects stay «لا يعيدها». Admin still sees everything and can change it before saving (academic-structure 15.15).
- **Attendance:** a student can be حاضر, متأخر or غائب. A late lecture has its own number in the totals; it changes no grade, like all attendance (lectures-attendance 7.1).
- **GitHub:** the owner asked for the upload on 2026-12-28. The repository `MohammadSbetany/Alakademia-Al3lmeya` has only `master` (not the `lane/` branches). The owner asked to make it public on the same day. Before that all versions of all files were scanned: no real secret, and only made-up phone and ID numbers. Everything that is pushed can be read by everybody, so never commit a real name, number, address of the server or secret. Recommended to the owner: private again before real students use the site. A deployment still needs the owner.
- **When students start, and how many:** the admin of the academy sets this up in the site. No question to the owner.
