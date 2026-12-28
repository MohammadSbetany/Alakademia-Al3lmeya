# الأكاديمية العلمية للعلوم الشرعية

A web app that runs an academy for Islamic studies: classes, books, lectures, attendance, exams and grades. All pages are in Arabic, from right to left, and made for phones first.

<div dir="rtl">

موقع لإدارة أكاديمية للعلوم الشرعية: الصفوف والكتب والمحاضرات والحضور والامتحانات والعلامات. لكل من الإدارة والمعلم والطالب صفحاته الخاصة، والموقع مصمم للهاتف أولًا.

</div>

**Status:** all parts are built and tested. The site is not online yet.

| The main page of a student | A teacher records the attendance | The grades of a student |
| --- | --- | --- |
| ![The main page of a student on a phone](docs/images/student-home.png) | ![Three buttons for each student: present, late, absent](docs/images/attendance.png) | ![The grades of a student on a phone](docs/images/student-grades.png) |

All names and numbers in the pictures are made up.

## What it does

The program has 4 study years. Each year has 2 semesters, and each semester has 3 subjects.

| Role | What this person can do |
| --- | --- |
| Admin | Creates all accounts, classes and lectures, releases the grades, and sees everything. Academic rules only warn admin, and admin can continue |
| Teacher | Only the own subjects: attendance, questions, exams and grades |
| Student | Only the own data: books, lectures, exams, practice and grades |

- **Books:** scanned PDF books, read page by page in the browser. Large files upload in parts, and go on after a lost connection.
- **Lectures and attendance:** present, late or absent. A teacher marks a class of 40 with a few taps.
- **Question bank and exams:** questions are written in the site or imported from a Word file. An exam has a time limit, saves every answer at once, and goes on after a lost connection. There are makeup exams too.
- **Practice exams:** students make their own from the question bank. They are closed while the student has an open exam in the subject.
- **Grades:** percentages for each part, averages, repeated subjects, and the move to the next year after the release.
- **Ready results:** the site never sends messages. Admin shares the results in WhatsApp with a button.

Three decisions explain a lot of the code:

1. Nobody can register alone. Login is only phone number + ID number, without a password, so the ID number is treated like a password: the database has only a code made from it (HMAC) and the last 4 digits.
2. Students never get a correct answer before the results are released, also not hidden in a response of the server.
3. History is never deleted. Every important change writes an entry in the audit log, in the same transaction.

**Built with** Next.js and TypeScript (pages and server), PostgreSQL and Prisma (database), Tailwind CSS (style), Zod (input checks), Vitest and Playwright (more than 7,000 automated tests).

## First start on your computer

You need **Node.js** 24.15 or newer, or 26 or newer (not 25), and **PostgreSQL 16**. The commands are for a Mac. Run them in the folder of the project, one after the other.

If the site already ran on this computer, you have a `.env` and a database. Then do only steps 1, 4, 5 and 6.

**1. Get the project and install the packages.** If you have the folder already, start with `node -v`. `npm ci` also makes the database client in `src/generated/`.
```bash
git clone https://github.com/MohammadSbetany/Alakademia-Al3lmeya.git
cd Alakademia-Al3lmeya
node -v
npm ci
```
You should see a version like `v24.15.0`, and later `added … packages`. Warnings with `npm warn` are normal.

**2. Prepare PostgreSQL** (only once). The name and password are the ones in `.env.example`. They are only for your computer.
```bash
brew install postgresql@16
brew services start postgresql@16
export PATH="$(brew --prefix)/opt/postgresql@16/bin:$PATH"
psql -d postgres -c "CREATE ROLE alakademia LOGIN CREATEDB PASSWORD 'alakademia_local'"
```
You should see `CREATE ROLE`. If it says `already exists`, that is fine too.

**3. Make your settings file** (only once). The second line writes a new random secret into the empty `HMAC_SECRET`.
```bash
cp -n .env.example .env
perl -pi -e "s/^HMAC_SECRET=$/HMAC_SECRET=$(openssl rand -hex 32)/" .env
```
You see nothing. Never put `.env` in Git, a chat or a screenshot. Never change `HMAC_SECRET` later: then no old account can log in.

**4. Create the database and its tables.**
```bash
npx prisma migrate deploy
```
You should see `All migrations have been successfully applied.` or `No pending migrations to apply.` (`npm run db:deploy` is only for the real site.)

**5. Add made-up data.** You can run this again on any day. It deletes nothing.
```bash
npm run seed:dev
```
You should see `Created ADMIN …` (or `Exists ADMIN …`), and then a list: each account and what you can look at with it.

**6. Start the site.** Stop it with `Ctrl+C`.
```bash
npm run dev
```
You should see `✓ Ready`. Open <http://localhost:3000/login> and log in with one of these made-up accounts:

| Account | Phone number | ID number |
| --- | --- | --- |
| Admin | 0590000001 | 000000001 |
| Teacher 1 | 0590000002 | 000000002 |
| Teacher 2 | 0590000003 | 000000003 |
| Student 1 | 0590000004 | 000000004 |

You should see "مرحبًا" and the name of the account. To open the site on a phone, follow the start of [docs/phone-test.md](docs/phone-test.md).

## All commands

Write `npm run` before each name. "Real site" means: only on the server, and only as [docs/deployment.md](docs/deployment.md) says.

| Name | What it does | When you need it |
| --- | --- | --- |
| `dev` | Starts the site for development. A change in the code shows at once | Every day |
| `build` | Makes the fast version of the site in `.next/` | Real site, and before a full test |
| `start` | Starts the built version. It stops with an error without `STORAGE_DRIVER` | Real site |
| `typecheck` | Checks the TypeScript types. No output after the command means: good | After every change |
| `test` | All unit and integration tests. Slow | Before a new version |
| `test:unit` | Tests of the rules, without a database. Fast | After every change |
| `test:integration` | Tests with a real database, which they create and delete | After a change of a rule, query or permission |
| `test:app-role` | The same tests, with the few database rights of the real site. It starts its own PostgreSQL | After a new table, or a change of the rights |
| `test:audit-probe` | The same tests, while the database notes every change: each change of history must have its audit entry in the same transaction | After a new operation that saves, or a new table with history |
| `test:e2e` | Builds the site and tests it in real browsers | After a change of a page |
| `check` | `prisma:generate`, `typecheck`, `build` and `test`, one after the other. No browser tests | Before a new version |
| `prisma:generate` | Makes the database client again | After a change of `prisma/schema.prisma` |
| `prisma:migrate` | The migration tool of Prisma, for example `npm run prisma:migrate status` | To see if a migration is missing |
| `seed:dev` | Adds the made-up data. It refuses a database that is not on your computer | First start, or for fresh dates |
| `seed:phone` | `seed:dev`, and more data for the test on phones | Before the phone test |
| `phone:site` | Builds the site and opens it for phones in your Wi-Fi, over http. Only with the made-up data of your own computer | For the phone test ([docs/phone-test.md](docs/phone-test.md)) |
| `make:test-books` | Writes two large made-up PDF files (400 MB) into `samples/` | To test the upload of books |
| `make:test-questions` | Writes a small Word file with questions into `samples/` | To test the import of questions |
| `create-admin` | Asks for the name of the database, then name, phone number and ID number, and creates the first admin or one more | Real site, once. Later only when no admin can log in: an admin creates others in the site |
| `check:storage` | Writes, reads and removes a test file in the storage of the books | Real site, after a change of the storage |
| `check:exams` | Says if a student is in an exam now. It only reads | Real site, before a new version |
| `check:data` | Checks that the data is right: students, exams, answers, grades, and the rules of the database. It only reads | Real site: after a restore or an incident, each month, and before a school year |
| `end-sessions` | Logs out everybody, or one role. It asks first | Real site, after an incident |
| `add-secret` | Adds a second secret when somebody has seen `HMAC_SECRET`. It asks first | Real site, after an incident |
| `seed:prod` | Creates the first admin from the three `ADMIN_` settings | Only on your own computer. On the real site `create-admin` |
| `db:deploy` | Runs the migrations and sets the rights of three database roles | Real site, each new version |
| `check:deployment` | Checks the running site through its https address | Real site, after the first start and after each new version |
| `backup` | Saves the database and the books, encrypted, in another storage | Real site, every hour |
| `restore` | Brings a backup back into an empty database | After a loss, and to practise |
| `restore:books` | Brings the book files back | After a loss, and to practise |
| `measure:exam` | Plays 500 students in one exam, and says if the computer is fast enough. About 6 minutes, in an own empty database | On the new server, before the first exam |
| `measure:grades` | Plays an academy of 1,000 students, and says if the pages of the grades and a release are fast enough. About 2 minutes, in an own empty database | On the new server, before the first release |
| `measure:pages` | Opens every page as a cheap phone on a slow connection, and says how heavy and how slow each one is. About 15 minutes, in an own empty database | After a change that adds a package or a large component |

Three more run by themselves: `postinstall` (after `npm ci`), `predev` and `prebuild` (they copy files for the book reader).

## Map of the code

| Folder or file | What is in it |
| --- | --- |
| `src/app/` | The pages. The folder is the address: `/teacher/lectures` is `src/app/teacher/lectures/page.tsx`. `[id]` is a part that changes |
| `src/app/actions/` | Server Actions: functions on the server that a form calls to save something |
| `src/app/api/` | Routes: addresses that give or take data, not a page |
| `src/components/` | The parts of the pages. Buttons, inputs and dialogs are in `src/components/ui/` |
| `src/lib/` | **The rules**, one folder for each subject: `src/lib/grades/`, `src/lib/exams/`, `src/lib/lectures/` … |
| `src/lib/db/queries/` | All database queries |
| `src/lib/i18n/messages/ar.ts` | All Arabic texts |
| `src/proxy.ts` | Runs before every request: request limit and security headers |
| `src/instrumentation.ts` | Runs once when the server starts: checks the settings |
| `src/instrumentation-client.ts` | Runs in the browser before every page: on a slow or lost connection it waits and asks again (`src/components/connection/`) |
| `prisma/` | `prisma/schema.prisma` has all tables. `prisma/migrations/` has every change of them, in order |
| `scripts/` | The commands of the table above. The made-up data is in `scripts/dev-seed/` |
| `tests/` | `tests/unit/`, `tests/integration/` and `tests/e2e/` (browser) |

A page only shows. A rule is never in a page or a component: look for it in `src/lib/`.

### Follow one click: a teacher saves attendance

Try it: log in as teacher 1, open a lecture of today, and choose "حاضر" for one student. The made-up lecture starts at 8:10 in the morning. Before that, the page says that it is too early.

1. **The page** `src/app/teacher/lectures/[id]/page.tsx` runs on the server. It checks the login and the role, and gets the lecture and its students.
2. **The component** `src/components/lectures/AttendanceForm.tsx` runs in the browser. It shows the buttons and remembers the choices. The button "حفظ الحضور" sends them, with the help of `src/components/bulk-save/use-bulk-save.ts`.
3. **The route** `src/app/api/lectures/[id]/attendance/route.ts` gets the request. It checks the origin, the role and the input (with Zod). It has no academic rule.
4. **The rule** is `saveAttendance()` in `src/lib/lectures/attendance.ts`: is this your lecture? Has it started? Is the day over? Did somebody else change the same student?
5. **The queries** are in `src/lib/db/queries/attendance.ts`. `saveValues()` writes the table `attendance`, and the history in `attendance_values`.
6. **The audit entry** `attendance_recorded` is written by `recordChange()` in `src/lib/academics/change.ts`. It is in the same transaction: both are saved, or nothing. All names of entries are in `src/lib/audit/index.ts`.
7. **The tests:** `tests/unit/components/attendance-form.test.tsx` (component), `tests/integration/lectures/route.test.ts` (route), `tests/integration/lectures/saving.test.ts` (rule and database), `tests/e2e/attendance.spec.ts` (browser).

Most other forms use a **Server Action** in step 3, not a route. Example: admin adds a lecture. `src/components/lectures/LectureForm.tsx` calls `createLecturesAction()` in `src/app/actions/lectures.ts`, and this calls `createLectures()` in `src/lib/lectures/lectures.ts`. Attendance has a route because Server Actions of one page wait for each other.

## Change something safely

Work on a new branch (`git switch -c my-change`), and make one small commit for each change. This Next.js version is new: read its guide in `node_modules/next/dist/docs/` before you use a feature.

**An Arabic text.** Change it in `src/lib/i18n/messages/ar.ts`. Keep words in braces, such as `{count}`. Then run `npm run test:unit -- tests/unit/i18n`. If it fails, the text is also in a file `requirements.md` or `design.md` in `.kiro/specs/`: change it there too.

**The database.**

1. Change `prisma/schema.prisma`.
2. `npx prisma migrate dev --create-only --name add_something` makes a new folder in `prisma/migrations/`. If Prisma wants to reset the database, answer no: a reset deletes all data.
3. Read the new file `migration.sql`. If it has more than one statement, write `BEGIN;` at the start and `COMMIT;` at the end.
4. `npx prisma migrate deploy`, then `npm run prisma:generate`, and start `npm run dev` again.
5. A new table also needs a line in `tests/integration/operations/rights.test.ts`.

Never change or delete a migration that is already in Git. Make a new one.

**The tests for a small change.** Run the type check and only the tests of the part that you changed. The example is for lectures:
```bash
npm run typecheck
npm run test:unit -- tests/unit/lectures
npm run test:integration -- tests/integration/lectures/saving.test.ts
npm run test:e2e -- --project=mobile attendance.spec.ts
```
You should see `passed` and no `failed`. Before the first browser test, run `npx playwright install chromium webkit firefox` once. The tests use their own databases (`alakademia_test…`), never your development data. If a test fails, find the reason. Never delete a test to make it pass.

**Everything**, before a new version. Stop `npm run dev` first, because both use `.next/`:
```bash
npm run check
npm run test:e2e
```
[docs/full-check.sh](docs/full-check.sh) does the same faster: many tests run at the same time. It needs a second copy of the project. It checks only what is in Git, so commit first:
```bash
git worktree add --detach ~/alakademia-check
mkdir -p ~/alakademia-check-logs
cd ~/alakademia-check && npm ci
BASE='postgresql://alakademia:alakademia_local@localhost:5432' docs/full-check.sh ~/alakademia-check ~/alakademia-check-logs
```
You should see `build 0`, `mobile 0`, `desktop 0`, `webkit 0`, `firefox 0`, and no line with `FAIL`. Then go back to the project folder and delete the copy with `git worktree remove ~/alakademia-check`.

### Rules that must never break

The full list is [.kiro/steering/security.md](.kiro/steering/security.md).

- The **server** checks login, role and "is this yours?" in every page, action and route. A hidden button is no protection.
- A teacher sees only the own subjects. A student sees only the own data.
- Never save, log or show a full ID number. The database has only a code made from it (HMAC) and the last 4 digits, and only admin sees these 4 digits.
- Students never get a correct answer of an exam before the results are released, also not hidden in a response.
- Check every input with Zod. Never build SQL from text.
- Never delete history: grades, attendance, enrollments, audit log. Every important change writes an audit entry.
- Secrets are only in `.env`, never in Git. Every secret of the real site is new.

## Other documents

| Document | What it is for |
| --- | --- |
| [docs/progress.md](docs/progress.md) | What is finished, what is open, and the decisions. Read it first |
| [docs/owner-review.md](docs/owner-review.md) and [docs/arabic-texts-to-review.md](docs/arabic-texts-to-review.md) | What the owner still has to check, and the list of Arabic texts |
| [docs/product-brief.md](docs/product-brief.md) and [docs/open-questions.md](docs/open-questions.md) | What the site must do, and the decisions of the owner |
| [docs/phone-test.md](docs/phone-test.md) | The test on real phones, step by step |
| [docs/deployment.md](docs/deployment.md) | Put the site on a real server, new versions, backup and restore |
| [docs/incident-plan.md](docs/incident-plan.md) | What to do when something bad happened |
| [docs/security-plan.md](docs/security-plan.md) | What we protect, and how |
| [docs/user-guide/](docs/user-guide/) | Arabic guides for admin, teachers and students |
| [docs/project-manager.md](docs/project-manager.md) and [docs/agent-rules.md](docs/agent-rules.md) | Rules for AI agents that work on the project |
| [.kiro/steering/](.kiro/steering/) | Rules for the code: structure, database, tests, Arabic pages, security |
| [.kiro/specs/](.kiro/specs/) | The 10 parts of the site, one folder for each |

Each part in `.kiro/specs/` has these files: `requirements.md` (what it must do), `design.md` (how it is built), `tasks.md` (the steps, ticked when done) and `coverage.md` (which test proves which requirement). Comments in the code such as `(7.14)` are numbers of these requirements. Do you want to know why something works in this way? Look there first.
