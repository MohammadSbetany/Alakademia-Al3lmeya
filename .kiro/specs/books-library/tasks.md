# Implementation Plan

## Overview

This plan builds `books-library` from [requirements.md](requirements.md) and [design.md](design.md) in small ordered tasks. Each task ends with a working project that can be committed. "§6" is a section of the design. "AS 44" is task 44 of the plan of `academic-structure`.

**How each task runs**

1. Do one task, run its tests, show the real output, tick it off here, then stop. A subagent does one phase, one task after the other. Read [docs/agent-rules.md](../../../docs/agent-rules.md) first.
2. A task is done only when `npm run check` passes. From phase 13 on, the end-to-end tests must pass too.
3. One local commit per finished task, named "Spec 3, task N: …". Nothing is pushed.
4. If the design or a requirement is wrong, correct it first and say so. Never weaken a test. A test that must change because a new table or setting exists gets the new values, and keeps every case.
5. New Arabic texts are shown to the project owner. All texts are in `src/lib/i18n/messages/ar.ts`. No other file in `src/` may contain Arabic, also not in comments (a test checks this).
6. Before a task uses Next.js, read its guide in `node_modules/next/dist/docs/`. Before it uses `pdfjs-dist`, `aws4fetch`, Prisma or Playwright, read their current documentation.

**The prototype** was deleted with task 49; Git keeps it. "Prototype:" in a task below names the files that the task started from, and "Missing:" what they did not have.

**Tests**

- Integration tests run on a real PostgreSQL database whose name starts with `alakademia_test`. Never `alakademia_dev`, and never a mocked database.
- No test needs the internet or an account (12.1). Each test run uses its own temporary storage folder, never `.storage`.
- "Standard tests" of a change means: success; each error; the exact audit entry; nothing saved when the audit entry fails; teacher, student, visitor and deactivated admin refused through the Server Action; the same request sent twice.
- Tests of pages with other people's data use `tests/integration/setup/no-secrets.ts`.

**Skills:** `supabase-postgres-best-practices` for phase 2; `permission-review` for actions, routes and queries; `ui-ux-pro-max` before and `arabic-rtl-review` after each page or component. The project rules win: no new library, font or color.

**Marks:** 👤 **YOU** is a step for the project owner. All other tasks are for the coding agent. No task needs an account, a payment or a secret.

## What each phase needs from `academic-structure`

AS 1 to 14 are built. Phases 1 to 13 need nothing else and can be built now, one after the other.

| Phase | Content | Model | Unfinished AS tasks needed |
|-------|---------|-------|----------------------------|
| 1 | Configuration and storage drivers | Opus | none |
| 2 | Tables | Opus | none |
| 3 | Rules (admin and teacher) | Opus | none |
| 4 | Upload | Opus | none |
| 5 | Check worker | Opus | none |
| 6 | Publishing | Opus | none |
| 7 | Delivery | Opus | none |
| 8 | First security review | Opus, new | none |
| 9 | Admin pages | Sonnet | none (see task 24 about AS 15) |
| 10 | Reader | Sonnet | none |
| 11 | "كتبي" for teachers | Sonnet | none |
| 12 | Seed | Sonnet | none |
| 13 | End-to-end tests (admin, teacher) | Sonnet | none |
| 14 | Books of students | Opus, then Sonnet | AS 21 to 23, 28 to 30, 37, 38, 44 |
| 15 | Links on class and offering pages | Sonnet | AS 48, 49, 50 |
| 16 | Second security review | Opus, new | as phases 14 and 15 |
| 17 | End-to-end tests (students) | Sonnet | AS 21, 44 |
| 18 | Final check | Opus, new | all of the above |

Until phase 14, students get no book: `bookPlaces` returns an empty list for them, so every check refuses.

## Tasks

### Phase 1: Configuration and storage drivers

**Model:** Opus. **Design:** §6, §10.3.

- [x] 1. Add the storage settings
  - Add `STORAGE_DRIVER`, `STORAGE_LOCAL_DIR` and the five `S3_*` values of §6.2 to the checked environment, with getters. Production requires the driver, and the folder for the local driver. `s3` requires all five values. `http://` only for `localhost` and `127.0.0.1`.
  - Production builds started by tests now need these settings: give `tests/e2e/env.ts` and `startBuiltServer` a local driver with a temporary folder. `each-file.ts` sets `STORAGE_LOCAL_DIR` to a temporary folder.
  - `.env.example` gets only these lines, with empty values: `STORAGE_DRIVER=`, `STORAGE_LOCAL_DIR=`, `S3_ENDPOINT=`, `S3_REGION=`, `S3_BUCKET=`, `S3_ACCESS_KEY_ID=`, `S3_SECRET_ACCESS_KEY=`, each with a comment that says "leave empty on your own computer".
  - **Nothing to add to `.env`:** an empty or missing value counts as not set, and in development the local driver with the folder `.storage` is the default. Do not open `.env`.
  - Add `.storage/` to `.gitignore`.
  - Files: `src/lib/config/env.ts`, `.env.example`, `.gitignore`, `tests/unit/config/env.test.ts`, `tests/e2e/env.ts`, `tests/integration/setup/built-server.ts`, `tests/integration/setup/each-file.ts`
  - Tests: each missing or invalid value is named and no value is printed; defaults in development; production without driver or folder; the built site exits with code 1 for `s3` without a bucket, and starts when the S3 address answers nothing; the old built-server tests pass
  - _Requirements: 12.2, 12.3, 12.8_

- [x] 2. Add the storage interface and the local driver
  - Prototype: `src/lib/storage/{types,local,index}.ts`. Missing: `index.ts` reads the checked `env` instead of `process.env`; the tests.
  - Files: `src/lib/storage/types.ts`, `src/lib/storage/local.ts`, `src/lib/storage/index.ts`, `tests/integration/storage/driver-tests.ts`, `tests/integration/storage/local.test.ts`
  - Tests (one shared set, used again in task 3): parts in any order, repeated and missing; join twice; `put`, `open` with a range, `size`, `remove` of a missing key; a key that leads outside the folder is refused; the folder is not under `public/`
  - _Requirements: 12.1, 12.4_

- [x] 3. Add the S3 driver and a small S3 server for tests
  - Add `aws4fetch` 1.0.20 with an exact version (check name, version and licence on npm first). Use `AwsV4Signer` with `fetch(url, { headers, body })`, never `AwsClient.fetch()` (§6.1).
  - Write an S3 server on `127.0.0.1` for tests: the 8 calls of the driver, it checks the signature, refuses a request without it, refuses a body without `Content-Length`, and can be told to fail, to answer slowly, or to lose an answer.
  - Prototype: `src/lib/storage/s3.ts`. Missing: the test server.
  - Files: `src/lib/storage/s3.ts`, `src/lib/storage/index.ts`, `package.json`, `package-lock.json`, `tests/integration/storage/s3-server.ts`, `tests/integration/storage/s3.test.ts`
  - Tests: the shared set of task 2; unsigned and wrongly signed requests are refused; three tries for 500, none for 403; an error code with no address or key; `200` with an error body on the join; no internet used; `npm audit`
  - _Requirements: 12.1, 12.2, 12.4_

### Phase 2: Tables

**Model:** Opus. **Design:** §4.

- [x] 4. Add the tables of the books
  - Copy the five models of §4.1 and the new relation fields. Create the migration. If Prisma asks to reset `alakademia_dev`, stop and ask.
  - Prototype: `prisma/books.prisma`
  - Files: `prisma/schema.prisma`, `prisma/migrations/<timestamp>_books/migration.sql`, `tests/integration/schema.test.ts`
  - Tests: the catalog has exactly the designed tables, columns, indexes and foreign keys; every moment is `timestamptz(3)`; the old tests pass. The check of `prisma migrate status` on `alakademia_dev` is for the project manager after the merge
  - _Requirements: 1.6, 1.8, 4.5_

- [x] 5. Add the constraints and triggers of the books
  - A second migration with the SQL of §4.2. Also extend the scan of `writes.test.ts`: only `src/lib/books/` and `src/lib/db/queries/` write to the book tables.
  - Prototype: `prisma/books_rules.sql`, the constraint test of `tests/books.test.ts`
  - Files: `prisma/migrations/<timestamp>_books_rules/migration.sql`, `tests/integration/books/constraints.test.ts`, `tests/unit/academics/writes.test.ts`
  - Tests: a second first edition; two editions of one year; the file of another edition; an edition without a file at commit; bad title, size, page count, part number and position; UPDATE of a file, DELETE and TRUNCATE of editions and files fail; `prisma migrate diff` finds no difference
  - _Requirements: 3.8, 4.6, 4.10_

### Phase 3: Rules

**Model:** Opus. **Design:** §5.1, §9, §11, §12.

- [x] 6. Add the texts and the audit actions
  - Add the group `books` to `ar.ts` with every text of §11. The design names `src/lib/i18n/messages/books.ts`: that file is **not** made, because Arabic is allowed only in `ar.ts`. Correct §3 and §11 of the design in the same commit. Add the seven actions of 13.1 to `AuditAction`.
  - Prototype: `src/lib/i18n/messages/books.ts` (goes into `ar.ts`)
  - Files: `src/lib/i18n/messages/ar.ts`, `src/lib/audit/index.ts`, `tests/unit/i18n/messages.test.ts`, `.kiro/specs/books-library/design.md`
  - Tests: every quoted Arabic text of the requirements exists exactly, with `[x]` written as `{x}` (the file name pattern of 11.2 and its example are not texts)
  - _Requirements: 4.1, 13.1_

- [x] 7. Add the pure rules
  - Editions and version, range header and file name, storage keys.
  - Prototype: `src/lib/books/{editions,delivery,keys}.ts`. Missing: the unit tests and the size text in whole "ميغابايت", at least 1.
  - Files: `src/lib/books/editions.ts`, `src/lib/books/delivery.ts`, `src/lib/books/keys.ts`, `src/lib/books/form-rules.ts` (limits and size, safe for the browser), `tests/unit/books/editions.test.ts`, `tests/unit/books/delivery.test.ts`
  - Tests: first edition, gaps, the same year; the version changes with each fact and not with the order; each row of the table in §9; forbidden and direction characters, 100 characters, the header with an Arabic name; no key contains a name
  - _Requirements: 4.5, 5.8, 6.2, 11.2, 11.3, 11.4, 13.6_

- [x] 8. Add the access rules for admin and teachers
  - `bookPlaces`, `allowedEdition`, `fileAccess`, and the queries they need. Students get an empty list until task 39. Import `taughtSubjects` from `@/lib/academics`. The only place with these rules.
  - Prototype: `src/lib/books/access.ts`, the read queries of `src/lib/db/queries/books.ts`
  - Files: `src/lib/books/access.ts`, `src/lib/books/index.ts`, `src/lib/db/queries/books.ts`, `tests/integration/books/world.ts`, `tests/integration/books/access.test.ts`
  - Tests: each test calls all three functions and expects the same answer. Teacher: each offering, both semesters, an ended assignment, a deactivated and reactivated teacher, two years with two editions, another subject. Admin: every file, hidden, stopped subject, a checked upload, an unchecked one. Student: nothing. Unknown ID and ID of another give the same answer; the order forbidden, hidden, updated
  - _Requirements: 1.9, 4.13, 5.10, 6.1, 6.2, 6.3, 6.4, 6.5, 7.5, 7.7_

### Phase 4: Upload

**Model:** Opus. **Design:** §5.2, §7.2, §7.5.

- [x] 9. Start an upload and save its parts
  - `startUpload`, `savePart`, `finishUpload`. Row first, then storage.
  - Prototype: the first part of `src/lib/books/uploads.ts`. Missing: its queries move to the query file; tests without Python files.
  - Files: `src/lib/books/uploads.ts`, `src/lib/db/queries/books.ts`, `tests/integration/books/uploads.test.ts`
  - Tests, with both drivers: name, size 0, over 500 MiB, unknown subject; `%PDF-` missing in part 1 removes the upload; wrong length and part number; a part sent again; parts out of order; join with a missing part; join again after a lost answer; two joins at once; the stored original is byte for byte the same; the file name loses control and direction characters
  - _Requirements: 2.11, 3.1, 3.2, 3.3, 3.6, 3.8_

- [x] 10. Remove uploads and clean up every hour
  - `removeUpload`, `removeExpiredUploads` and the timer (first after 5 minutes, then every hour). The timer only logs a failure.
  - Prototype: the last part of `src/lib/books/uploads.ts`, `claimRemoval`. Missing: the timer; a failure for one row must not stop the other rows (today it does).
  - Files: `src/lib/books/uploads.ts`, `src/lib/db/queries/books.ts`, `src/instrumentation-node.ts`, `src/instrumentation.ts`, `tests/integration/books/cleanup.test.ts`
  - Tests: cancel leaves no row and no file; 23 and 25 hours; activity delays the removal; a failed removal is finished by the next run; one failing row and the others are removed; two cleanups at once; a published book is never touched
  - _Requirements: 2.4, 2.12, 3.7, 12.5_

- [x] 11. Add the route for one part and the actions to start and cancel
  - `hasOwnOrigin`, the parts route and `startBookUpload`, `cancelBookUpload`. Check role and origin before the body is read. A storage failure answers `books.saveFailed` (not the general busy text of `runAction`) and is logged with the ID only. Change the scan test so a route may start with `authorizeChange` when the next line returns the 403 answer; keep all its old cases.
  - Prototype: `src/lib/security/origin.ts`, `src/app/api/books/uploads/[uploadId]/parts/[part]/route.ts`
  - Files: `src/lib/security/origin.ts`, `src/app/api/books/uploads/[uploadId]/parts/[part]/route.ts`, `src/app/actions/books.ts`, `tests/unit/auth/authorization-coverage.test.ts`, `tests/integration/books/upload-routes.test.ts`
  - Tests: admin; teacher, student and deactivated admin change nothing and store nothing; visitor redirected; other origin and no origin 403; body too long or without length; a part of 5 MiB passes on the built site with `proxy.ts`; storage off gives 503 and `books.saveFailed`; no file name or key in the log
  - _Requirements: 6.6, 6.7, 7.2, 7.7, 12.5, 12.7_

### Phase 5: Check worker

**Model:** Opus. **Design:** §2, §7.3.

- [x] 12. Generate test PDF files
  - A small generator in TypeScript, without new packages and without Python: N pages of text or noisy images of a chosen size; wrong `startxref`, cut file, no pages, one broken page, owner password, password, not a PDF, empty. For JPEG 2000 and JBIG2 commit two tiny files, made once (the command is written beside them).
  - Prototype: `tests/gen.py`, `tests/variants.py` (only as a description)
  - Files: `scripts/test-pdf.ts`, `tests/unit/books/test-pdf.test.ts`, `tests/fixtures/books/jpx.pdf`, `tests/fixtures/books/jbig2.pdf`, `tests/fixtures/books/make.mjs`
  - Tests: each file has the property that its name says (checked with `pdfjs-dist`, added here: 6.5.438, exact version, licence checked on npm; `package.json`, `package-lock.json`); no real book and no personal data
  - _Requirements: 12.1_

- [x] 13. Cut a PDF into page files in a worker
  - `splitPages` and the worker. The worker imports `pdf.worker.mjs` itself (§7.3).
  - Prototype: `src/lib/books/split.ts`, `src/lib/books/split-worker.mjs`
  - Files: `src/lib/books/split.ts`, `src/lib/books/split-worker.mjs`, `tests/integration/books/split.test.ts`
  - Tests: every file of task 12; 30 seconds without a result (with a short limit in the test); slow reads and saves do not count; a worker that cannot start throws and does not say "damaged"; the step limits of 64 MB and 15 seconds; each page file opens alone
  - _Requirements: 3.3, 3.4, 3.5, 3.8_

- [x] 14. Check an upload step by step
  - `checkUpload` and the check route.
  - Prototype: `checkUpload` in `src/lib/books/uploads.ts`, `saveCheckProgress`, `src/app/api/books/uploads/[uploadId]/check/route.ts`, `tests/uploads.test.ts`
  - Files: `src/lib/books/uploads.ts`, `src/app/api/books/uploads/[uploadId]/check/route.ts`, `tests/integration/books/check.test.ts`, `tests/integration/books/upload-routes.test.ts`, `tests/integration/books/built-check.test.ts`
  - Tests, with both drivers: progress until all pages are ready; each refusal removes the upload and leaves the current book; storage failure keeps the upload and can be repeated; cancel during a step leaves no file; two steps at once; the route for each role and origin; **on the built site** a good file passes and a damaged one is refused; by hand once, with a 515 MB-class file of 500 MiB or less: time and memory, shown in the report
  - _Requirements: 2.8, 3.3, 3.4, 3.5, 3.6, 3.7, 12.5_

### Phase 6: Publishing

**Model:** Opus. **Design:** §5.2, §7.1, §7.4, §12.

- [x] 15. Publish an upload
  - `publishUpload` with `runChange`: first book, replacement, new edition. No storage call in the transaction.
  - Prototype: `publishUpload` in `src/lib/books/changes.ts`, `lockReadyUpload`, the race tests of `tests/books.test.ts`
  - Files: `src/lib/books/changes.ts`, `src/lib/db/queries/books.ts`, `tests/integration/books/publish.test.ts`, `tests/integration/books/publish-races.test.ts`, `tests/integration/books/standard-tests.ts`
  - Tests: standard tests; 8 equal requests give 1 file and 1 entry; two admins, and the second upload can still be published; publish against removal, 60 rounds; same file; year taken; an upload older than 24 hours; unchecked upload; the old file stays current until the publish; the exact `details`; publish beside a change of a class
  - _Requirements: 2.10, 4.3, 4.4, 4.5, 4.6, 4.9, 4.14, 13.1, 13.2, 13.3, 13.5, 13.6, 13.7_

- [x] 16. Change a published book
  - `restoreFile`, `updateEdition`, `setEditionHidden`, `changedClasses`.
  - Prototype: the rest of `src/lib/books/changes.ts`, `classesWithSubject`
  - Files: `src/lib/books/changes.ts`, `src/lib/db/queries/books.ts`, `tests/integration/books/changes.test.ts`
  - Tests: standard tests; an old version; a request that changes nothing writes no entry; the first edition gets no start year; a moved start year; the classes for a replacement, a new edition and a move; no file or edition is ever removed; title of 100 and 101 characters
  - _Requirements: 1.8, 4.7, 4.8, 4.10, 4.11, 4.12, 13.1, 13.2, 13.3, 13.6_

- [x] 17. Add the Server Actions for publishing and changes
  - `previewBookChange`, `publishBook`, `restoreBookFile`, `updateBookEdition`, `setBookEditionHidden`, all with `authorizeChange(['ADMIN'])` and Zod. The person and the address come from the session.
  - Files: `src/app/actions/books.ts`, `tests/integration/books/actions.test.ts`
  - Tests: every action of `books.ts` as teacher, student, visitor and deactivated admin; extra fields and IDs that are no UUID; the preview changes nothing
  - _Requirements: 4.7, 6.6, 6.7, 7.2, 7.7, 13.4_

### Phase 7: Delivery

**Model:** Opus. **Design:** §8.1, §8.3, §9, §10.

- [x] 18. Deliver one page file
  - The page route with `responses.ts`. The reader checks the access with `HEAD` (§8.4): export a `HEAD` that checks and does not open the storage. Add the route to `ANY_ROLE` of the scan test.
  - Prototype: `src/lib/books/responses.ts`, `src/app/api/books/files/[fileId]/pages/[page]/route.ts`. Missing: `HEAD`.
  - Files: `src/lib/books/responses.ts`, `src/app/api/books/files/[fileId]/pages/[page]/route.ts`, `tests/unit/auth/authorization-coverage.test.ts`, `tests/integration/books/page-route.test.ts`
  - Tests: admin and teacher; other teacher, student, visitor, deactivated account and after logout get no byte; unknown ID, no UUID, page 0, past the end; hidden; replaced file gives 409; `no-store`, `X-Accel-Buffering`, length; storage off gives 503 and a log with book ID and page only; the address copied a moment before does not work without the session
  - _Requirements: 4.13, 7.1, 7.3, 7.6, 7.9, 7.11, 10.1, 10.8, 10.9, 10.10, 12.6, 12.7_

- [x] 19. Download the original file
  - The one route of the Pages Router. The default name comes from `messages.books.defaultTitle`, the years from `yearName`. The scan test allows exactly this file in `src/pages/`.
  - Prototype: `src/pages/api/books/files/[fileId]/download.ts`, `findNameFacts`
  - Files: `src/pages/api/books/files/[fileId]/download.ts`, `src/lib/db/queries/books.ts`, `tests/unit/auth/authorization-coverage.test.ts`, `tests/integration/books/download.test.ts`
  - Tests **on the built site**, with both drivers: the bytes are equal to the upload; `Content-Length`; each row of §9; `Range` with a changed session gives only 401; after a replacement 409 and no byte; each role; refusals redirect to `/login?expired=1`, `/403` or `/books/problem`; the Arabic name in the header; storage off; the reader is gone after a cancelled download (no open file)
  - _Requirements: 4.11, 7.1, 7.2, 7.3, 7.6, 11.1, 11.2, 11.4, 11.5, 11.6, 12.6_

- [x] 20. Save and read the last page
  - The position route with `hasOwnOrigin`. Saved only for the user of the session, only for the current file and an existing page.
  - Missing: all of it.
  - Files: `src/lib/books/position.ts`, `src/app/api/books/editions/[editionId]/position/route.ts`, `src/lib/db/queries/books.ts`, `tests/unit/auth/authorization-coverage.test.ts`, `tests/integration/books/position.test.ts`
  - Tests: save and read; two users; no route or query returns the position of another user, also to admin; hidden or not allowed gives 403; old file ID and page past the end save nothing; other origin; two saves at once
  - _Requirements: 9.12, 9.14_

- [x] 21. Serve the files of pdfjs
  - A script copies `wasm`, `cmaps`, `standard_fonts` and `iccs` to `public/pdfjs/6.5.438/` before `dev` and `build` (`predev`, `prebuild`). Add `pdfjs/` to the exceptions of the `matcher` in `src/proxy.ts`, the cache header in `next.config.ts`, and `public/pdfjs/` to `.gitignore`. Remove the comments about a storage origin (§10.1).
  - Files: `scripts/copy-pdfjs.ts`, `package.json`, `next.config.ts`, `src/proxy.ts`, `.gitignore`, `.kiro/specs/foundation-auth/design.md`, `tests/integration/books/pdfjs-files.test.ts`
  - Tests **on the built site**: a `wasm` file has the long cache header and no `no-store`; pages keep their policy, which is unchanged; `git status` shows no copied file
  - _Requirements: 9.1, 10.1_

### Phase 8: First security review

**Model:** Opus, a new subagent that wrote none of this code.

- [x] 22. Review phases 1 to 7
  - Use the `permission-review` skill. Try to break it: every route and action as teacher, student, visitor and deactivated account; other IDs; extra fields; keys outside the folder; false `Content-Length`; requests at the same time; bad PDF files; a failing storage in the middle of each step. Read every response, header and log line for keys, addresses and names.
  - Files: fixes with a test for each problem, and `tests/integration/books/permissions.test.ts`
  - Tests: a table of every action and route against all kinds of visitors; a new one without a row makes the test fail
  - _Requirements: 2.11, 6.6, 6.7, 7.1, 7.2, 7.3, 7.5, 7.11, 12.4, 12.7_

### Phase 9: Admin pages

**Model:** Sonnet. **Design:** §7.2, §7.4, §11. Every page: first `requireAuth()` and `requireRole()`, dynamic, no `style` attribute in server HTML, works at 360px, touch targets of 44px.

- [x] 23. Build the list of books
  - `adminBooks` and the page, linked from the admin dashboard. Reuse `Pagination` and `StatusBadge`.
  - Missing: all of it.
  - Files: `src/lib/book-admin/`, `src/lib/db/queries/book-pages.ts`, `src/app/admin/books/page.tsx`, `src/app/admin/dashboard/page.tsx`, `tests/integration/books/pages-admin-list.test.tsx`
  - Tests: every subject, also stopped ones; pages, size and date of the newest edition; "لا يوجد كتاب" with its button; filter, search and 20 per page together; "لا توجد نتائج"; teacher and student get `/403`
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 7.4_

- [x] 24. Build the upload component
  - Choose a file, check name and size, send the parts with `XMLHttpRequest`, percentage, cancel, retry after 1, 2, 4 … 30 seconds and at once when online again, wake lock where it exists, the question before leaving (also for links in the site), the message and new-tab login when the session ends, then call the check until it is ready.
  - Missing: all of it.
  - Files: `src/components/books/BookUploader.tsx`, `src/components/books/upload-job.ts`, `src/components/bulk-save/use-leave-guard.ts`, `tests/unit/components/book-uploader.test.tsx`
  - Tests: each text and state of 2.2 to 2.8 and 3.1 to 3.7; a lost part is sent again and the upload does not start over; cancel calls the action; the session ends and the upload goes on after login (§7.2, not tested in the experiment)
  - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 3.1, 3.2, 3.7_

- [x] 25. Build the book page of a subject and the publish dialog
  - Editions newest first with files and uploader; uploads of the last 24 hours that wait; the two actions of 4.1; the start year; the title; the dialog with the changed classes. After "تغيّرت البيانات" the page reloads and still offers the upload. `ConfirmDialog` needs `children`: if AS 15 has not added it, add only that prop here with its test.
  - Missing: all of it.
  - Files: `src/app/admin/books/[subjectId]/page.tsx`, `src/components/books/{SubjectBookManager,PublishDialog,ChangedClasses,FileFacts}.tsx`, `src/components/books/use-book-change.ts`, `src/lib/book-admin/subject.ts`, `src/lib/db/queries/book-pages.ts`, `tests/integration/books/pages-admin-subject.test.ts`, `tests/unit/components/publish-dialog.test.tsx`
  - Tests: subject, file name, pages and size before publishing; opening the page or a dialog changes nothing; no storage key in the page response; wrong ID; a second selection after a refused file
  - _Requirements: 1.7, 2.9, 2.10, 3.7, 4.1, 4.2, 4.4, 4.7, 7.11, 13.4, 13.7_

- [x] 26. Add the actions for an edition and its files
  - Title and start year, hide and show, use an older file again, download of older files.
  - Files: `src/components/books/EditionCard.tsx`, `src/app/admin/books/[subjectId]/page.tsx`, `tests/unit/components/edition-card.test.tsx`
  - Tests: each action only from a confirmation; no delete button; the first edition has no start year field; error texts beside the field; the view link of each file (the page comes with task 29)
  - _Requirements: 1.8, 4.8, 4.10, 4.11, 4.12, 13.4_

### Phase 10: Reader

**Model:** Sonnet. **Design:** §8. Load `pdfjs-dist/legacy/build/pdf.min.mjs` and its worker only in the reader. The prototype has no reader.

- [x] 27. Show one page and move between pages
  - `PageCanvas` and `BookReader`: fitted to the width, one browser worker for the visit, one canvas, at most the shown page and 2 ahead, Arabic order of the buttons and arrow keys, page number field, loading text.
  - Files: `src/components/books/PageCanvas.tsx`, `src/components/books/BookReader.tsx`, `tests/unit/components/book-reader.test.tsx`
  - Tests: first and last page buttons; arrow keys; 0123 and ٠١٢٣ (with `convertArabicDigits`); wrong numbers; never more than 2 pages ahead, and a jump cancels them; `isImageDecoderSupported` is one constant
  - _Requirements: 9.2, 9.3, 9.5, 9.6, 9.7, 9.8, 9.9, 10.1, 10.4, 10.5_

- [x] 28. Add zoom, moving and swipes
  - Own code with pointer events, 1 to 4 times, `touch-action: none`. Redraw after zooming, at most 16 million pixels. Put the gesture arithmetic in pure functions.
  - Files: `src/components/books/gestures.ts`, `src/components/books/PageCanvas.tsx`, `src/components/books/BookReader.tsx`, `tests/unit/books/gestures.test.ts`
  - Tests: swipe of 49 and 50px, more high than wide; direction; no page change when zoomed; limits of moving; pinch and buttons stop at 1 and 4; the pixel limit
  - _Requirements: 9.4, 9.10, 9.11, 9.15_

- [x] 29. Build the two reader pages
  - `/books/[editionId]` gives the reader only the file ID, page count, title and start page. `/admin/books/files/[fileId]` shows any file, also an unpublished one, and saves no position. Add the first to `ANY_ROLE`.
  - Files: `src/app/books/[editionId]/page.tsx`, `src/app/admin/books/files/[fileId]/page.tsx`, `tests/unit/auth/authorization-coverage.test.ts`, `tests/integration/books/pages-reader.test.ts`
  - Tests: the saved page, and the last page when the file got shorter; not allowed, unknown and invalid ID give `/403`; hidden shows the text; visitor to `/login`; the response has no key and no other position
  - _Requirements: 2.9, 4.13, 6.5, 7.4, 7.5, 9.1, 9.12, 9.13_

- [x] 30. Handle failures and the end of a session, and save the last page
  - Each row of the table in §8.1; `checkAccess()` of §8.4; the position 2 seconds after a page and on `pagehide`; `LogoutButton` sends on `BroadcastChannel('session')`.
  - Files: `src/components/books/BookReader.tsx`, `src/components/layout/LogoutButton.tsx`, `tests/unit/components/book-reader.test.tsx`
  - Tests: redirect to `/login?expired=1`; 403, 409, 503 and no network, each with its text and button; the canvas is cleared before a message; "فتح الكتاب" loads the page again; a failed save is silent; logout message; back from the memory of the browser
  - _Requirements: 4.13, 7.8, 7.10, 9.12, 10.6, 10.8, 10.9, 10.10, 12.6_

- [x] 31. Build the page after a refused download
  - One of three fixed texts from the reason, with a link back. No data. Add it to `ANY_ROLE`.
  - Files: `src/app/books/problem/page.tsx`, `tests/unit/auth/authorization-coverage.test.ts`, `tests/integration/books/pages-problem.test.ts`
  - Tests: each reason; an unknown reason; visitor to `/login`
  - _Requirements: 4.13, 12.6_

### Phase 11: "كتبي" for teachers

**Model:** Sonnet. **Design:** §11.

- [x] 32. Build "كتبي" with the books of a teacher
  - `teacherBooks` from `bookPlaces`, the page, `BookButtons`, and the link on the teacher and student dashboards. A student sees the empty text until task 40.
  - Files: `src/lib/books/lists.ts`, `src/lib/db/queries/book-pages.ts`, `src/app/books/page.tsx`, `src/components/books/BookButtons.tsx`, `src/app/teacher/dashboard/page.tsx`, `src/app/student/dashboard/page.tsx`, `tests/integration/books/pages-my-books.test.ts`
  - Tests: groups by year, newest first; each edition once per year; past assignments; no book, hidden and no subject texts; the download button with the size; the download is a plain link without `download`; admin gets `/403`
  - _Requirements: 6.1, 6.3, 8.1, 8.3, 8.4, 8.5, 8.6, 8.7, 11.1_

### Phase 12: Seed

**Model:** Sonnet. **Design:** §13.

- [x] 33. Add a sample book to the development seed
  - A generated book of 12 pages for one subject, and one subject without a book, both taught by the first teacher account. Create the year, subjects, class and assignment with the operations if they are missing, and publish through `startUpload` … `publishUpload`.
  - Files: `scripts/dev-seed.ts`, `scripts/test-pdf.ts`, `tests/integration/seed-dev.test.ts`
  - Tests: running twice adds nothing; it still refuses production; the teacher sees both subjects in "كتبي"
  - _Requirements: 12.9_

- [x] 34. Write the deployment notes and the storage check command
  - §14 of the design: private bucket, a key for this bucket only, no public access, lifecycle rule, host and proxy limits, traffic, **backup of the book files together with the database** (12.10), and one command that writes, reads and removes a test file.
  - Files: `docs/deployment.md`, `scripts/check-storage.ts`, `package.json`, `tests/integration/books/check-storage.test.ts`
  - Tests: the command with both drivers; a failure names the code, never a key or an address
  - _Requirements: 12.4, 12.10_

### Phase 13: End-to-end tests of admin and teacher

**Model:** Sonnet. **Design:** §13. Always on the built site (two mistakes of the experiment appeared only there), in Chromium and WebKit at 360×640, plus the desktop project. Wait for `domcontentloaded`.

- [x] 35. Add WebKit and the book test setup
  - Add a WebKit project for the book tests (`npx playwright install webkit`, a one-time download). The session cookie is `Secure` in production: first check that WebKit keeps it on `http://localhost`; if not, put a local HTTPS proxy with a test certificate in front, and never make the cookie less safe. The setup makes the books with `scripts/test-pdf.ts`, and an environment value chooses the local driver or the test S3 server.
  - Files: `playwright.config.ts`, `tests/e2e/env.ts`, `tests/e2e/global-setup.ts`, `tests/e2e/books-setup.ts`
  - Tests: login and the sample book open in both browsers, with each driver; no internet used
  - _Requirements: 9.1, 12.1, 12.2_

- [x] 36. Test upload and publishing in the browser
  - Files: `tests/e2e/books-admin.spec.ts`
  - Tests with **both drivers**: upload with a lost connection → check → preview → publish; cancel; wrong files; replace; new edition; hide and show; two admins; no policy violation in the console. The S3 run covers the length of each request
  - _Requirements: 2.2, 2.6, 2.7, 2.9, 2.10, 3.7, 4.1, 12.2_

- [x] 37. Test reading and download in the browser
  - Files: `tests/e2e/books-reading.spec.ts`
  - Tests: read → jump → zoom → replace while open → download with an Arabic name (same bytes) → logout → back; logout in another tab; JPEG, JPEG 2000, JBIG2 and text pages without a violation; 360px upright and sideways without horizontal scrolling; 44px targets and Arabic names; a failed page and "إعادة المحاولة"
  - _Requirements: 7.8, 7.10, 9.1, 9.2, 9.3, 9.15, 10.6, 10.10, 11.1, 11.4_

- [x] 38. Test large books on a slow connection
  - Generate the test book of 10.2 (300 pages, 150 MB) and one of 500 pages in a temporary folder. Chromium with 1.6 Mbps and 150 ms. These slow tests run only when asked for (`E2E_LARGE=1`); run them for this task and in task 48.
  - Files: `tests/e2e/books-large.spec.ts`
  - Tests: first page within 15 s; three jumps within 5 s each; no request for the original while reading; 500 pages one after another without a reload, memory shown
  - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.7_

### Phase 14: Books of students

**Needs AS 21 to 23, 28 to 30, 37, 38 and 44.** AS 44 gives `subjectsByClass`; the others make the situations of the tests.

- [x] 39. Give students their books (**Model:** Opus)
  - The student branch of `bookPlaces` with `loadStudents`, `subjectsByClass` and the moved enrollments of `loadMoves` (from `academic-state.ts`).
  - Prototype: the student part of `src/lib/books/access.ts`, the access test of `tests/books.test.ts`
  - Files: `src/lib/books/access.ts`, `tests/integration/books/access-students.test.ts`, `tests/integration/books/page-route.test.ts`, `tests/integration/books/download.test.ts`, `tests/integration/books/position.test.ts`, `tests/integration/books/pages-links.test.ts`
  - Tests: one table of students against editions for each of 5.1 to 5.11, also every label, "أُضيف بالخطأ" and its undo, transfer and its undo, a subject-only membership, a subject added after leaving or a result, two editions, deactivation and reactivation; the three functions agree; random students against a second calculation; page, download and last page as another student
  - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9, 5.10, 5.11, 7.6_

- [x] 40. Show the books of a student in "كتبي" (**Model:** Sonnet)
  - `studentBooks`, grouped by class with `classLabel`: current first, then the newest year.
  - Files: `src/lib/books/lists.ts`, `src/app/books/page.tsx`, `tests/integration/books/pages-my-books.test.ts`
  - Tests: order, name, year and label; a class marked by mistake is not there; no subject and never in a class; hidden and missing books; no data of other students in the response; the list shows exactly what the reader allows
  - _Requirements: 8.1, 8.2, 8.4, 8.5, 8.6, 8.7_

### Phase 15: Links on class and offering pages

**Model:** Sonnet. **Needs AS 48, 49 and 50.**

- [x] 41. Link each subject and offering to its book
  - The student's class page and "موادي الحالية", and the teacher's offering pages. The links come from `lists.ts`; without a book, the text of 8.5 stands there.
  - Files: `src/lib/books/lists.ts`, `src/components/books/BookButtons.tsx`, `src/app/student/classes/[id]/page.tsx`, `src/app/student/subjects/page.tsx`, `src/app/teacher/offerings/page.tsx`, `src/app/teacher/offerings/[id]/page.tsx`, `tests/integration/books/pages-links.test.ts`
  - Tests: the edition of that class or year; no book and hidden; no link that the reader would refuse
  - _Requirements: 8.6, 8.8_

### Phase 16: Second security review

**Model:** Opus, a new subagent that wrote none of this code.

- [x] 42. Review the pages and the access of students
  - As task 22, for phases 9 to 15: the full responses of every page, the pages after logout, the access table against the requirements, and the reader with changed addresses.
  - Files: fixes with a test for each problem, `tests/integration/books/permissions.test.ts`
  - Tests: every page, action and route of this spec against admin, teacher, student, visitor and deactivated account, with own, other and unknown IDs
  - _Requirements: 5.9, 6.4, 7.1, 7.3, 7.4, 7.5, 7.6, 7.8, 9.14_

### Phase 17: End-to-end tests of students

**Model:** Sonnet. **Needs AS 21 and 44.** Same rules as phase 13.

- [x] 43. Test the student journey in the browser
  - The development seed puts the first student into the class of the sample book (done: `scripts/dev-seed/academics.ts`).
  - Files: `scripts/dev-seed.ts`, `tests/integration/seed-dev.test.ts`, `tests/e2e/books-student.spec.ts`
  - Tests with both drivers: "كتبي" → read → last page again in a second browser → download; another student and a teacher of another subject are refused; deactivation while a book is open
  - _Requirements: 5.1, 7.3, 7.6, 8.1, 9.12, 12.9_

### Phase 18: Final check

- [x] 44. Prepare the phone tests
  - Phones reach the development server by the address of the Mac. Next.js blocks this for its development files: add `allowedDevOrigins` from the variable `PHONE_HOST`, only when it is set. Add `npm run make:test-books`, which writes the books of 150 MB and 500 pages to `samples/` (not in Git). **Model:** Sonnet.
  - Files: `next.config.ts`, `package.json`, `scripts/make-test-books.ts`, `.gitignore`
  - Tests: without `PHONE_HOST` the setting is absent; the two files have the pages and sizes; `samples/` is ignored
  - _Requirements: 9.1, 10.7_

- [ ] 45. 👤 **YOU**: Test books on real phones
  - **One session for all phone tests:** `docs/phone-test.md`, steps 12–15 and 39–44. It covers this task.
  - You need: your Mac, an iPhone, an Android phone, and if you can a Windows computer. All on the same Wi-Fi that you trust. Do not change `.env`.

  1. On the Mac, open Terminal and run these lines, one after the other:

     ```bash
     cd "/Users/mohammadsbetany/GitHub Projects/Alakademia-Al3lmeya"
     npm run seed:dev
     npm run make:test-books
     export PHONE_HOST=$(ipconfig getifaddr en0)
     echo "Open on the phone: http://$PHONE_HOST:3000/login"
     npm run dev -- -H 0.0.0.0
     ```

  2. Open that address on the phone. The test accounts (phone and ID number) are printed by `npm run seed:dev`.
  3. Send the files in the folder `samples` to the phones with AirDrop, USB or cable.
  4. On the phone, log in as admin. Open "الكتب". Upload the 150 MB book.
  5. While it uploads: turn Wi-Fi off and on. Then lock the screen. Then open another app. Come back. Does it continue? (This test address is not HTTPS, so the screen may switch off by itself.)
  6. Publish the book. Then upload and publish the 500-page book.
  7. On the iPhone, read the 500-page book page by page to the end. Does Safari reload the page? Tell me.
  8. Zoom with two fingers. Move the page. Swipe both ways. Turn the phone sideways.
  9. Tap "تحميل" on the iPhone, the Android phone and Windows. Is the Arabic file name correct?
  10. Start a download, turn Wi-Fi off and on. Does it continue?
  11. Log out. Press the back button, and on iPhone swipe back. You must not see the book.
  12. Read the new Arabic texts on the screens. Tell me what to change.
  13. On the Mac, press Control + C to stop the server.

  - Files: none
  - Check: you send me the result of each step
  - _Requirements: 9.1, 9.4, 9.10, 9.11, 9.15, 10.7, 11.4_

- [ ] 46. Fix what the phones showed
  - **Model:** Sonnet for pages, Opus for delivery and upload. If Safari reloads, set the decoder constant to `false` (§8.2) and test again. If it still fails, stop and report: smaller page images are a design change.
  - Files: the files of the problem, with a test for each fix
  - Tests: all tests
  - _Requirements: 9.15, 10.7_

- [ ] 47. Try real scans of the academy
  - Risk 3 of §18: upload some real scans on the local site. The project manager asks the owner for them. They stay in `samples/` and never go into Git or a report.
  - Files: none, or fixes with a generated test file that shows the same problem
  - Tests: each scan passes the check and every page is shown, or the reason is reported
  - _Requirements: 3.4, 3.8, 10.2_

- [x] 48. Check every requirement
  - **Model:** Opus, a new subagent. Run `npm run check`, all end-to-end tests with both drivers, the large tests, and `npm audit`. Review with the `permission-review` and `arabic-rtl-review` skills. Go through all 128 criteria and show the test or file that proves each one. Report anything missing instead of marking it done.
  - Files: `.kiro/specs/books-library/tasks.md`, plus fixes if a check fails
  - Tests: all, and the production build
  - _Requirements: all_

- [x] 49. Delete the prototype
  - First check that nothing outside the folder uses it, and that each of its tests has an equal test in the project. Git keeps the old files.
  - Files: `.kiro/specs/books-library/prototype/` (deleted), `.kiro/specs/books-library/design.md`; the project manager updates `docs/progress.md`
  - Tests: `npm run check` passes without the folder; no file mentions it any more, except this plan
  - _Requirements: none, cleaning up_

## Later work (2026-12-28)

Work after the plan above, by branches that the project manager reviewed and merged. Each line names the criteria or the design section that describe it. No numbers, so a later task keeps its own.

- [x] `lane/desktop-ideas`, idea 12: a whole page in the reader from 64rem. _Requirements: 9.16; design §8.2_
- [x] `lane/sec-input`: the search of the admin list takes `%`, `_` and `\` as they are (`containing()` in `queries/like.ts`). _Requirements: 1.4_
- [x] `lane/arabic-search`: the search by subject name finds every spelling (`subjects.search_name`). _Requirements: 1.4; `foundation-auth` 19.3_
- [x] `lane/failures`: an upload or an older file that is missing or cut in the storage is not published and never sent as a whole file; a program that the system stops (`SIGKILL`) is not the fault of the book. _Requirements: 12.11; design §7.3, §7.4, §9_
- [x] `lane/desktop-look`: the two page buttons of the reader stay on the screen on a computer too. _Design: §8.2_
- [x] `lane/slow-net`: an upload ends a request in which nothing moves for 60 seconds, and the reader loads its code together with the first page. _Requirements: 2.6; design §7.2, §8.2_
- [x] `lane/a11y`: the reader has no zoom on single characters (WCAG 2.1.4). _Design: §8.2_
- [x] `lane/arabic-words`: the words that the owner chose, `docs/arabic-wording-questions.md`, questions 9, 18. _Requirements: 12.5_

## Requirements Coverage

Each entry shows a requirement criterion and the tasks that build or test it. Task 48 checks all of them again and is not counted here. The table was written by a script from the tasks above.

| Requirement | Criterion → tasks |
|---|---|
| 1. Books Page for Admin | 1.1 → 23; 1.2 → 23; 1.3 → 23; 1.4 → 23; 1.5 → 23; 1.6 → 4; 1.7 → 25; 1.8 → 4, 16, 26; 1.9 → 8 |
| 2. Uploading a Book | 2.1 → 24; 2.2 → 24, 36; 2.3 → 24; 2.4 → 10, 24; 2.5 → 24; 2.6 → 24, 36; 2.7 → 24, 36; 2.8 → 14, 24; 2.9 → 25, 29, 36; 2.10 → 15, 25, 36; 2.11 → 9, 22; 2.12 → 10 |
| 3. File Checks | 3.1 → 9, 24; 3.2 → 9, 24; 3.3 → 9, 13, 14; 3.4 → 13, 14, 47; 3.5 → 13, 14; 3.6 → 9, 14; 3.7 → 10, 14, 24, 25, 36; 3.8 → 5, 9, 13, 47 |
| 4. Replacing a Book | 4.1 → 6, 25, 36; 4.2 → 25; 4.3 → 15; 4.4 → 15, 25; 4.5 → 4, 7, 15; 4.6 → 5, 15; 4.7 → 16, 17, 25; 4.8 → 16, 26; 4.9 → 15; 4.10 → 5, 16, 26; 4.11 → 16, 19, 26; 4.12 → 16, 26; 4.13 → 8, 18, 29, 30, 31; 4.14 → 15 |
| 5. Books a Student May Use | 5.1 → 39, 43; 5.2 → 39; 5.3 → 39; 5.4 → 39; 5.5 → 39; 5.6 → 39; 5.7 → 39; 5.8 → 7, 39; 5.9 → 39, 42; 5.10 → 8, 39; 5.11 → 39 |
| 6. Books a Teacher or Admin May Use | 6.1 → 8, 32; 6.2 → 7, 8; 6.3 → 8, 32; 6.4 → 8, 42; 6.5 → 8, 29; 6.6 → 11, 17, 22; 6.7 → 11, 17, 22 |
| 7. Protection of Book Files | 7.1 → 18, 19, 22, 42; 7.2 → 11, 17, 19, 22; 7.3 → 18, 19, 22, 42, 43; 7.4 → 23, 29, 42; 7.5 → 8, 22, 29, 42; 7.6 → 18, 19, 39, 42, 43; 7.7 → 8, 11, 17; 7.8 → 30, 37, 42; 7.9 → 18; 7.10 → 30, 37; 7.11 → 18, 22, 25 |
| 8. Book Lists for Students and Teachers | 8.1 → 32, 40, 43; 8.2 → 40; 8.3 → 32; 8.4 → 32, 40; 8.5 → 32, 40; 8.6 → 32, 40, 41; 8.7 → 32, 40; 8.8 → 41 |
| 9. Reading Online | 9.1 → 21, 29, 35, 37, 44, 45; 9.2 → 27, 37; 9.3 → 27, 37; 9.4 → 28, 45; 9.5 → 27; 9.6 → 27; 9.7 → 27; 9.8 → 27; 9.9 → 27; 9.10 → 28, 45; 9.11 → 28, 45; 9.12 → 20, 29, 30, 43; 9.13 → 29; 9.14 → 20, 42; 9.15 → 28, 37, 45, 46 |
| 10. Large Books and Slow Connections | 10.1 → 18, 21, 27, 38; 10.2 → 38, 47; 10.3 → 38; 10.4 → 27, 38; 10.5 → 27; 10.6 → 30, 37; 10.7 → 38, 44, 45, 46; 10.8 → 18, 30; 10.9 → 18, 30; 10.10 → 18, 30, 37 |
| 11. Download | 11.1 → 19, 32, 37; 11.2 → 7, 19; 11.3 → 7; 11.4 → 7, 19, 37, 45; 11.5 → 19; 11.6 → 19 |
| 12. Storage and Failures | 12.1 → 2, 3, 12, 35; 12.2 → 1, 3, 35, 36; 12.3 → 1; 12.4 → 2, 3, 22, 34; 12.5 → 10, 11, 14; 12.6 → 18, 19, 30, 31; 12.7 → 11, 18, 22; 12.8 → 1; 12.9 → 33, 43; 12.10 → 34 |
| 13. Audit and Safe Changes | 13.1 → 6, 15, 16; 13.2 → 15, 16; 13.3 → 15, 16; 13.4 → 17, 25, 26; 13.5 → 15; 13.6 → 7, 15, 16; 13.7 → 15, 25 |

**Total:** 128 of 128 criteria in 13 requirements are covered by at least one task.

Added on 2026-12-28, built by the work under "Later work" and not in the table: 12.11. With it there are 129 criteria.
