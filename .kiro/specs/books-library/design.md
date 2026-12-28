# Design Document

**Status:** approved, 2026-12-27. Requirements: [requirements.md](requirements.md) (129 criteria since 2026-12-28). Builds on [foundation-auth](../foundation-auth/design.md) and [academic-structure](../academic-structure/design.md).

Numbers such as 7.3 are criteria of the requirements. "§4" is a section of this document. The Prisma schema, the SQL, the server code and the delivery were run on PostgreSQL 16, Prisma 7.10.1 and a production build of Next.js 16.5.3, with a local folder and with an S3 server as storage. What was not run is marked "not tested".

## 1. Overview and key decisions

Admin uploads a PDF in parts of 5 MiB through the site. The server joins the parts, checks the file and makes one small PDF for each page. Admin looks at it and publishes it. The reader loads only these small files, one per page. "تحميل" delivers the original file. Every request passes one permission function.

| # | Decision | Reason |
|---|----------|--------|
| D1 | At upload, the server makes one small PDF per page. The reader loads only these. The original stays unchanged for the download | Reading the original in pieces took 105 s to the first page for an ordinary 150 MB file. Page files need 6 s, whatever program made the PDF (§2) |
| D2 | Upload in parts of 5 MiB through the site, not directly to the storage | One way for development, tests and production. No storage address or key ever leaves the server, also not to admin. 5 MiB is the smallest part S3 accepts, and it is below the 11 MB that Next.js keeps of a body when `proxy.ts` exists |
| D3 | The check runs in steps: one request, at most about 15 s or 64 MB, in a process of its own | A damaged PDF can neither stop the site nor keep it busy. A worker thread was not enough: when V8 has no memory left in a thread, it ends the whole site. A file of 100 KB did this (task 22). Works on hosts with short time limits. Admin sees progress |
| D4 | One small storage interface with two drivers: local folder and S3 | 12.1 and 12.2. The S3 driver needs 8 calls, so a signing library of 0 dependencies is enough |
| D5 | The file ID is the ID of its upload. Storage keys and all addresses contain it | Publishing copies nothing. An address always means the same bytes, so pages of two files can never mix (10.10, 11.6) |
| D6 | The rules about who may read are one function, `fileAccess()`, on top of the access functions of `academic-structure` | Pages, page files and downloads cannot disagree |
| D7 | All changes run in `runChange()` of `academic-structure`, with its lock. No call to the storage inside a transaction | A move of a class and a change of an edition cannot cross. Slow storage never holds a database connection |
| D8 | The content hash is the SHA-256 of the part hashes | "The same file" (4.9) is known without reading 500 MB again. All uploads use the same part size, so equal files give equal hashes |
| D9 | Admin's page sends a version: a hash of all facts about the book of the subject | 13.6 without a counter that somebody can forget to raise |
| D10 | The download is one API route of the Pages Router. Everything else is in the App Router | Route Handlers of Next.js 16.5.3 remove `Content-Length`. Without it Chrome gave up after a lost connection; with it Chrome continued (§2), and shows the progress |
| D11 | Host: a normal server (or container) without a short limit for the length of a response | 500 MB at 1.6 Mbps takes 42 minutes (§14) |

**New packages**

| Package | Version | Licence | Last release | Why |
|---------|---------|---------|--------------|-----|
| `pdfjs-dist` | 6.5.438 | Apache-2.0 | 2026-11-01 | Shows pages, checks files, cuts out pages. One library for all three |
| `aws4fetch` | 1.0.20 | MIT | 2024-08-28 | Signs S3 requests. No dependencies |

Both with exact versions. `npm audit`: 0 problems. `pdfjs-dist` brings one optional package, `@napi-rs/canvas` (29 MB, only on the server). We do not use it; running without it is not tested. Rejected: `@aws-sdk/client-s3` 3.1197.0 (Apache-2.0, 26 packages, 19 MB; the replacement if `aws4fetch` ever fails), `mupdf` (AGPL), `pdf-lib` 1.17.1 (loads the whole file, last release 2022), `@tus/server` and `@uppy/core` (more than we need).

## 2. Measurements

Slow connection: 1.6 Mbps, 150 ms delay, screen 360×640 with 3 pixels per point. Computer browsers, not phones. "C / W" is Chromium / WebKit.

| Question | Result |
|----------|--------|
| Original read in pieces, 300 pages, 150 MB, flat page list: first page | 104.9 / 104.8 s, 20.7 MB. Limit of 10.2: 15 s |
| Same with other page lists (nested, object streams, linearized): first page | 6.9 to 12.2 s. It depends on the program that made the PDF |
| **Page files, test book of 10.2:** first page | **5.8 / 5.9 s**, 1.07 MB with the program code |
| **Page files, test book of 10.3:** page 212 | **2.8 / 2.9 s**, 0.52 MB |
| Page files, 500 pages, 515 MB: first page, page 400 | 8.3 / 8.5 s, 5.4 / 5.5 s |
| JPEG 2000 scan, 1.6 MB per page: first page, other page | 12.1 / 13.3 s, 8.7 s |
| JBIG2 (black and white) scan: first page, other page | 4.1 / 4.2 s, 0.6 s |
| Memory after reading 500 pages: original in pieces | 1587 / 1947 MB, still growing |
| Memory after reading 500 pages: page files | 900 / 1508 MB, stops growing. 409 / 697 MB with the slower decoder (§8.2) |
| Check of 500 pages, 515 MB: local folder, S3 server | 3.9 s, 8.2 s in 8 steps; 14 s through the site on a busy computer |
| Same with 60 ms for each storage request | 68 s, longest step 9.3 s |
| Memory of the server during that check | 200 to 250 MB more than before it. Task 14, 499 MiB on the built site of a busy computer: 26 s in 8 steps, longest 5.7 s, up to 420 MB more |
| Cut file of 150 MB | Refused after 30 s. Without the limit: 251 s of work |
| 200 downloads of 500 MB at the same time, slow readers | Memory did not grow noticeably, 0 busy database connections, a page request took 21 to 158 ms meanwhile. After disconnecting, 0 open files |
| 1000 page requests, 50 at a time | Local folder 1.5 s, S3 server 3.2 to 4.6 s. On a busy computer up to 11.9 s |
| `fileAccess()` | 1.5 to 1.7 ms |
| Download cut at 60%, Chrome | With `Content-Length`: continues with `Range` and `If-Range`, same bytes. Without: "canceled" |
| Download cut at 60%, WebKit | Fails in both cases; the user starts again. Real iPhones: §15 |
| Upload with 3 s without connection and two reset requests | Continues from the last part in both browsers |

| Reader under the content security policy of `foundation-auth`: JPEG, JPEG 2000, JBIG2 and text pages | All shown in both browsers, 0 violations, in production and development |

10.2 and 10.3 are met. No product rule has to change (§16).

## 3. Files

```
src/lib/books/
├── index.ts            # Public API
├── editions.ts         # editionFor, bookVersion. Pure
├── access.ts           # The rules of Requirements 5 and 6
├── changes.ts          # publishUpload, restoreFile, updateEdition, setEditionHidden, changedClasses
├── uploads.ts          # startUpload, savePart, checkUpload, removeUpload, removeExpiredUploads
├── split.ts            # splitPages: runs the process, limits its time
├── split-process.mjs   # Opens the PDF, returns one PDF per page. Knows nothing about storage
├── delivery.ts         # parseRange, downloadName, attachment. Pure
├── form-rules.ts       # Limits and size in megabytes, safe for the browser
├── keys.ts             # originalKey, pageKey
├── lists.ts            # Data of the admin pages and of "كتبي"
└── responses.ts        # problem(), headers of private answers
src/lib/storage/
├── index.ts            # bookStorage(): the driver of the configuration
├── types.ts            # BookStorage, PART_BYTES, StorageError
├── local.ts
└── s3.ts
src/lib/security/origin.ts                        # hasOwnOrigin
src/lib/db/queries/books.ts
src/lib/db/queries/book-pages.ts                  # What the admin pages read
src/lib/book-admin/                               # adminBooks, subjectBook
src/app/actions/books.ts
src/app/admin/books/page.tsx                      # List
src/app/admin/books/[subjectId]/page.tsx          # Editions, files, upload
src/app/admin/books/files/[fileId]/page.tsx       # Reader for any file, also before publishing
src/app/books/page.tsx                            # "كتبي"
src/app/books/[editionId]/page.tsx                # Reader
src/app/books/problem/page.tsx                    # Message after a refused download
src/app/api/books/files/[fileId]/pages/[page]/route.ts
src/app/api/books/uploads/[uploadId]/parts/[part]/route.ts
src/app/api/books/uploads/[uploadId]/check/route.ts
src/app/api/books/editions/[editionId]/position/route.ts
src/pages/api/books/files/[fileId]/download.ts    # The only file of the Pages Router (D10)
src/components/books/                             # BookUploader, PublishDialog, EditionCard, BookReader, PageCanvas, BookButtons
public/pdfjs/6.5.438/                             # wasm, cmaps, standard_fonts, iccs: copied from the package before `dev` and `build`, not in Git
```

## 4. Data model

### 4.1 Prisma schema

New fields in models of the other specs: `User` gets `bookFiles BookFile[]`, `bookUploads BookUpload[]`, `readingPositions ReadingPosition[]`; `AcademicYear` gets `bookEditions BookEdition[]`; `Subject` gets `bookEditions BookEdition[]` and `bookUploads BookUpload[]`.

```prisma
// The book of a subject is the set of its editions. An edition is never deleted
model BookEdition {
  id            String    @id @default(uuid()) @db.Uuid
  subjectId     String    @map("subject_id") @db.Uuid
  startYearId   String?   @map("start_year_id") @db.Uuid // Null: the first edition, for all classes before the second one
  title         String? // Null: the page shows the standard title with the name of the subject
  currentFileId String    @map("current_file_id") @db.Uuid
  hiddenAt      DateTime? @map("hidden_at") @db.Timestamptz(3)
  createdAt     DateTime  @default(now()) @map("created_at") @db.Timestamptz(3)
  updatedAt     DateTime  @updatedAt @map("updated_at") @db.Timestamptz(3)

  subject     Subject           @relation(fields: [subjectId], references: [id], onDelete: Restrict)
  startYear   AcademicYear?     @relation(fields: [startYearId], references: [id], onDelete: Restrict)
  // Two columns, so the current file always belongs to this edition
  currentFile BookFile          @relation("CurrentFile", fields: [currentFileId, id], references: [id, editionId], onDelete: Restrict)
  files       BookFile[]        @relation("EditionFiles")
  positions   ReadingPosition[]

  @@unique([subjectId, startYearId])
  @@index([startYearId])
  @@map("book_editions")
}

// A published PDF. Never changed or deleted. The storage keys come from the id
model BookFile {
  id           String   @id @db.Uuid // The id of its upload, so one upload is published at most once
  editionId    String   @map("edition_id") @db.Uuid
  originalName String   @map("original_name")
  sizeBytes    Int      @map("size_bytes") // At most 500 MB, so an integer is enough
  pageCount    Int      @map("page_count")
  contentHash  String   @map("content_hash")
  uploadedById String   @map("uploaded_by_id") @db.Uuid
  uploadedAt   DateTime @map("uploaded_at") @db.Timestamptz(3)
  createdAt    DateTime @default(now()) @map("created_at") @db.Timestamptz(3) // When it was published

  edition    BookEdition   @relation("EditionFiles", fields: [editionId], references: [id], onDelete: Restrict)
  uploadedBy User          @relation(fields: [uploadedById], references: [id], onDelete: Restrict)
  currentIn  BookEdition[] @relation("CurrentFile")

  @@unique([id, editionId]) // Target of the foreign key of book_editions
  @@index([editionId])
  @@map("book_files")
}

// A file that is not published yet. The row is deleted when it is published, cancelled, refused or 24 hours old
model BookUpload {
  id              String    @id @db.Uuid
  subjectId       String    @map("subject_id") @db.Uuid
  uploadedById    String    @map("uploaded_by_id") @db.Uuid
  originalName    String    @map("original_name")
  sizeBytes       Int       @map("size_bytes")
  storageUploadId String?   @map("storage_upload_id") // Null once all parts are joined
  contentHash     String?   @map("content_hash") // Set when all parts are joined
  pageCount       Int?      @map("page_count") // Set by the first step of the check
  pagesReady      Int       @default(0) @map("pages_ready") // Equal to pageCount: checked, ready to publish
  pagesBytes      Int       @default(0) @map("pages_bytes") // Of the ready page files together. At most 2,000 MB, so an integer is enough
  removedAt       DateTime? @map("removed_at") @db.Timestamptz(3) // Set before its files are deleted from storage
  lastActivityAt  DateTime  @map("last_activity_at") @db.Timestamptz(3)
  createdAt       DateTime  @default(now()) @map("created_at") @db.Timestamptz(3)

  subject    Subject          @relation(fields: [subjectId], references: [id], onDelete: Restrict)
  uploadedBy User             @relation(fields: [uploadedById], references: [id], onDelete: Restrict)
  parts      BookUploadPart[]

  @@index([subjectId])
  @@index([lastActivityAt])
  @@map("book_uploads")
}

model BookUploadPart {
  uploadId String @map("upload_id") @db.Uuid
  part     Int    @db.SmallInt // From 1
  etag     String // From the storage, needed to join the parts
  sha256   String

  upload BookUpload @relation(fields: [uploadId], references: [id], onDelete: Cascade)

  @@id([uploadId, part])
  @@map("book_upload_parts")
}

// The last page a user read. Only this user ever gets it
model ReadingPosition {
  userId    String   @map("user_id") @db.Uuid
  editionId String   @map("edition_id") @db.Uuid
  page      Int
  createdAt DateTime @default(now()) @map("created_at") @db.Timestamptz(3)
  updatedAt DateTime @updatedAt @map("updated_at") @db.Timestamptz(3)

  user    User        @relation(fields: [userId], references: [id], onDelete: Cascade)
  edition BookEdition @relation(fields: [editionId], references: [id], onDelete: Restrict)

  @@id([userId, editionId])
  @@index([editionId])
  @@map("reading_positions")
}
```

### 4.2 Raw SQL

A second migration of the same step. `refuse_history_change()` exists since `academic-structure`.

```sql
-- One first edition per subject. The generated unique index does not see two empty years as equal
CREATE UNIQUE INDEX book_editions_one_first ON book_editions (subject_id) WHERE start_year_id IS NULL;

-- An edition and its first file point at each other, so this is checked when the transaction ends
ALTER TABLE book_editions ALTER CONSTRAINT book_editions_current_file_id_id_fkey DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE book_editions ADD CONSTRAINT book_editions_title
  CHECK (title <> '' AND title = btrim(title) AND char_length(title) <= 100);
ALTER TABLE book_files ADD CONSTRAINT book_files_values
  CHECK (size_bytes BETWEEN 1 AND 524288000 AND page_count >= 1);
ALTER TABLE book_uploads ADD CONSTRAINT book_uploads_values
  CHECK (size_bytes BETWEEN 1 AND 524288000 AND page_count >= 1 AND pages_ready >= 0
    AND pages_ready <= coalesce(page_count, 0));
ALTER TABLE book_upload_parts ADD CONSTRAINT book_upload_parts_part CHECK (part BETWEEN 1 AND 100);
ALTER TABLE reading_positions ADD CONSTRAINT reading_positions_page CHECK (page >= 1);

-- Editions and files are never deleted, and a file never changes (4.10). The function is from spec 2
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['book_editions', 'book_files'] LOOP
    EXECUTE format('CREATE TRIGGER refuse_delete BEFORE DELETE ON %I
      FOR EACH ROW EXECUTE FUNCTION refuse_history_change()', t);
    EXECUTE format('CREATE TRIGGER refuse_truncate BEFORE TRUNCATE ON %I
      FOR EACH STATEMENT EXECUTE FUNCTION refuse_history_change()', t);
  END LOOP;
END;
$$;
CREATE TRIGGER refuse_update BEFORE UPDATE ON book_files
  FOR EACH ROW EXECUTE FUNCTION refuse_history_change();
```

A third migration, from the security review (task 22). A constant default does not rewrite the table, and every existing row passes the check:

```sql
ALTER TABLE "book_uploads" ADD COLUMN "pages_bytes" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE book_uploads ADD CONSTRAINT book_uploads_pages_bytes CHECK (pages_bytes BETWEEN 0 AND 2097152000);
```

`migrate diff` shows no difference after these migrations. `book_editions` and `book_files` point at each other, so an edition without a file, or with the file of another edition, cannot be saved.

- **Nothing about the state is stored twice.** "No book" means no edition. "Ready to publish" means `pages_ready = page_count`. "Current" means `current_file_id`.
- **The page files are derived data.** They can be made again from the original. The original is never changed (3.8).

### 4.3 Storage keys

`books/<file id>/original.pdf` and `books/<file id>/pages/<page>.pdf`. No name, subject or person is in a key. Each book needs about twice its size: 1 GB for a book of 500 MB. What pages share, such as a font or a picture, is in the file of each of these pages. So the page files of a book may have at most 2,000 MB together (§7.3).

## 5. Permissions

### 5.1 Who may read: `access.ts`

The rules exist only here. The functions take the user from the session (7.7).

```ts
type Reader = { id: string; role: Role }
/** One subject the user may read, in one academic year. classId only for students */
type Place = { subjectId: string; yearStart: Day; classId: string | null }

bookPlaces(user: Reader): Promise<Place[]>
/** null: not allowed or no such edition; both look the same. A hidden edition is returned, with hiddenAt */
allowedEdition(user: Reader, edition: { id: string; subjectId: string }): Promise<Edition | null>
/** Called for every page file and every download */
fileAccess(user: Reader, fileId: string): Promise<
  { ok: true; file: { id; sizeBytes; pageCount; editionId: string | null } } | { ok: false; reason: 'forbidden' | 'hidden' | 'updated' }>
```

| Role | Places | Files |
|------|--------|-------|
| Student | `subjectsByClass(state, moves)` of `academic-structure`, with the year of the class. It already leaves out memberships marked "أُضيف بالخطأ", and subjects added after the student left | Only the current file of an edition that is not hidden |
| Teacher | `taughtSubjects(tx, teacherId)`: every assignment, also ended ones, with the year of the offering | Same |
| Admin | - | Every file, and every upload whose check is complete |

For each place, the edition is `editionFor(editions, yearStart)`: the latest start year that is not after the year. A student with places in two years gets both editions (5.8).

Order of the answers in `fileAccess`: unknown or not allowed → `forbidden`; hidden → `hidden`; not the current file any more → `updated`. So nobody learns that a book exists unless they may read it.

### 5.2 Who may do what

| Entry point | Check | Refused |
|-------------|-------|---------|
| Pages `/admin/books/**` | `requireAuth`, `requireRole(['ADMIN'])` | `/login`, `/403` |
| Page `/books` | `requireAuth`, `requireRole(['STUDENT', 'TEACHER'])` | `/login`, `/403` |
| Page `/books/[editionId]` | `requireAuth`, `allowedEdition` | `/login`; `/403` for not allowed, unknown and invalid IDs; the message of 4.13 for a hidden edition |
| Page `/books/problem?reason=` `hidden`, `updated` or `storage` | `requireAuth`. Shows one of three fixed messages, no data | `/login` |
| `GET` and `HEAD` `…/pages/[page]` | `requireAuth`, `fileAccess` | Redirect to `/login`; 403, 409 or 503 as JSON `{ reason }`, so the reader shows the right message |
| `GET …/download` | `validateSession(request.cookies.session)`, `fileAccess` | Redirect to `/login?expired=1`, `/403` or `/books/problem`. With a `Range` header: only the status 401, 403, 409 or 503, so that no web page is written into a PDF |
| `PUT …/parts/[part]`, `POST …/check` | `hasOwnOrigin`, `authorizeChange(['ADMIN'])`, before the body is read, with the answers of `src/lib/http/save-route.ts` | 403 with `auth.actionForbidden`; redirect to `/login`. Another refusal has the status 200 and `success: false`, a failure of the storage 503 |
| `PUT …/position` | `hasOwnOrigin`, `requireAuth`, `allowedEdition`, not hidden | 403; redirect to `/login`. An old file or a page that does not exist: status 200 with `success: false` |
| Server Actions of `books.ts` | `authorizeChange(['ADMIN'])`, and the role again inside the transaction | `/login`; `auth.actionForbidden` |

`validateSession()` returns null for a deactivated user, so 7.6 holds from the next request on. `requireAuth()` does not work in the Pages Router, so the download calls `validateSession()` itself.

## 6. Storage and configuration

### 6.1 Interface

```ts
type ByteRange = { start: number; end: number } // Both bytes are included
interface BookStorage {
  startUpload(key: string): Promise<string>
  putPart(key: string, uploadId: string, part: number, bytes: Uint8Array): Promise<string> // etag
  finishUpload(key: string, uploadId: string, parts: { part: number; etag: string }[]): Promise<void>
  abortUpload(key: string, uploadId: string): Promise<void>
  put(key: string, bytes: Uint8Array): Promise<void>
  open(key: string, range?: ByteRange): Promise<{ body: ReadableStream<Uint8Array>; size: number }>
  size(key: string): Promise<number | null> // null: does not exist
  remove(key: string): Promise<void>         // No error when it does not exist
}
```

- **Local:** parts are written at their place in one file, which gets its final name at the end. At the end the etag of each part, its SHA-256, is compared with the bytes on the disk, as S3 does it, so a missing part never becomes a hole of zeros. Other files are written under a temporary name first. Only the user of the server can read the folder. An error has only the code of the system, such as `ENOENT`, never the path.
- **Both drivers** refuse a key that is not made of plain names between `/`, before anything else happens. `..` would also leave the bucket in an S3 address.
- **Both** pass the same tests. Changing the driver changes only the configuration.
- **S3:** addresses of the form `endpoint/bucket/key`. Three tries for answers of 500 and above, and for a lost connection except after a `POST`, because nobody knows whether that one worked. 30 s until an answer starts. A redirect is not followed. The SHA-256 of a body is signed, so S3 refuses bytes that changed on the way. `StorageError` has a `code` such as `GET_404_NoSuchKey` or `PUT_ECONNREFUSED`: the method, the status and the code, never an address or a key.
- **Use `AwsV4Signer` and call `fetch(url, { headers, body })`. Do not use `AwsClient.fetch()`.** It sends a `Request` object, and the changed `fetch` of Next.js sends that without its length. S3 answers 411. This works in Vitest and fails only inside Next.js, so an E2E test covers it.

### 6.2 Configuration

Added to `src/lib/config/env.ts`:

| Variable | Value |
|----------|-------|
| `STORAGE_DRIVER` | `local` or `s3`. Required in production; `local` otherwise |
| `STORAGE_LOCAL_DIR` | Folder of the local driver. Default `.storage`, which is added to `.gitignore`. In production it must be set, as a full path, because the folder of the app is replaced at each deployment. A folder inside `public/` or `.next/` is refused, because Next.js serves these files |
| `S3_ENDPOINT` | `https://…`; `http://` only for `localhost` and `127.0.0.1`. No login, `?` or `#` in it |
| `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | Required when the driver is `s3` |

`validateEnvOrExit()` already stops the start and names the variable without its value (12.3). The start does not contact the storage: the site must also start while the storage is down (12.8). The deployment guide has one command that writes, reads and removes a test file.

`next.config.ts` needs no setting for books, except the cache header for `/pdfjs/` (§10).

## 7. Uploading and publishing

### 7.1 Functions

```ts
MAX_FILE_BYTES = 500 * 1024 * 1024 // 524,288,000. "ميغابايت" is 1,048,576 bytes everywhere
MAX_PAGES_BYTES = 2000 * 1024 * 1024 // All page files of one upload
UPLOAD_LIFETIME_MS = 24 * 60 * 60 * 1000

startUpload(userId, { subjectId, fileName, sizeBytes }): Promise<Outcome<{ uploadId: string; partBytes: number }>>
savePart(uploadId, part, bytes): Promise<Outcome<null>>
checkUpload(uploadId): Promise<Outcome<{ pageCount: number; pagesReady: number }>> // One step
removeUpload(uploadId, idleSince?): Promise<boolean>
removeExpiredUploads(now): Promise<number>

splitPages({ size, firstPage, opened, read, save }): Promise<{ pageCount; nextPage } | { refused: 'password' | 'damaged' }>

type Base = { subjectId: string; version: string }
publishUpload(ctx, Base & { uploadId, target: { kind: 'first'; title } | { kind: 'replace'; editionId } | { kind: 'edition'; startYearId; title } }): Promise<Outcome<{ fileId }>>
restoreFile(ctx, Base & { fileId }): Promise<Outcome<null>>
updateEdition(ctx, Base & { editionId, title, startYearId }): Promise<Outcome<null>>
setEditionHidden(ctx, Base & { editionId, hidden }): Promise<Outcome<null>>
changedClasses(subjectId, change): Promise<Outcome<{ id; name; studyYear; yearStart; yearEnd }[]>> // For the dialog of 4.7. Also books.yearTaken

editionsOf(tx, subjectIds); findFile(tx, id); classesWithSubject(tx, subjectId); yearStarts(tx, ids)
lockReadyUpload(tx, id, activeSince); claimRemoval(tx, id, now, idleSince?); saveCheckProgress(tx, id, now, { pageCount, pagesReady, pagesBytes })
```

`Outcome`, `ChangeContext`, `fail` and `runChange` are those of `academic-structure`.

### 7.2 Upload

1. The browser checks the name and the size (3.1, 3.2) and calls the action `startBookUpload`. The server checks both again.
2. **Row first, then storage.** `startUpload` saves the `book_uploads` row and then starts the upload in the storage. Whatever fails, the cleanup finds the row.
3. The browser sends the parts one after another with `XMLHttpRequest`, which reports progress. Each part is one `PUT` with the bytes as the body.
4. `savePart` checks that the part has exactly the expected length. Part 1 must contain `%PDF-` in its first 1024 bytes; if not, the upload is removed and admin sees 3.3 after 5 MiB, not after 500 MB. Then it stores the part, and saves its etag and hash. Sending a part again replaces it.
5. No answer, or 500 and above: the browser shows 2.6 and tries the same part again after 1, 2, 4 … at most 30 s, and at once when the browser reports that the connection is back. A request in which no byte moves for 60 seconds is stopped and counts as no answer (`NOTHING_MOVES` in `upload-job.ts`, for parts and for the steps of the check): a dead connection can swallow a request without an error. If the answer comes from `/login` (`responseURL`), the session ended: `auth.sessionExpired` with a link that opens the login in a new tab; the upload continues after it (not tested).
6. While uploading, a screen wake lock is requested where it exists. `beforeunload` asks before leaving; links inside the site ask with `ConfirmDialog`.
7. "إلغاء الرفع" stops the request and calls `cancelBookUpload`.

### 7.3 Check

`POST …/check` joins the parts once, then does one step. The browser repeats it until `pagesReady = pageCount`.

1. Join: `finishUpload` in the storage, compare the stored size with the expected size, save the content hash. If the storage joined them already and the answer was lost, the size shows it.
2. The process opens the PDF. It imports `pdf.worker.mjs` itself. Without this import pdfjs looks for the file by its path and fails in the built site, and every good book looked damaged. It asks the site for the bytes it needs, 8 pieces of at most 4 MB at a time. The page count is saved before the first page file is written, so the cleanup always knows how many files may exist.
3. The process cuts out page after page with `extractPages`. The images are copied, not made again. At most 4 pages wait for the storage.
4. After 64 MB read, 64 MB written or 15 s the step ends and saves `pages_ready` and `pages_bytes`. The written bytes count too, because a picture that all pages share is read once and written for each page: 31 MB became 630 MB. One server runs one step at a time, also for different uploads, so several bad files at once cannot fill its memory. The others wait. If two steps overlap on two servers, both write the same bytes, and the higher number wins.

| What happens | Result |
|--------------|--------|
| No `%PDF-` | `books.notPdf`, upload removed |
| pdfjs asks for a password | `books.password`, upload removed. A file with only an owner password opens without one and is accepted |
| pdfjs cannot open it, 0 pages, more than 10,000 pages, a page cannot be cut out, more than 2,000 MB for all page files, 30 s of work without a result, or more than 1 GB for the objects of pdfjs or 1.5 GB for the whole process | `books.damaged`, upload removed |
| The process fails before its message `started`, the system stops it (`SIGKILL`, when the server has no memory left; its own limit uses `SIGUSR2`), the storage gives fewer bytes than asked, or the storage or database fails | 503, `books.saveFailed`. The upload stays, and admin can repeat the check |
| Cancelled during the step | The step deletes what it wrote, and answers `academics.staleData`. If the upload was published meanwhile, its files stay |

The check opens every page but does not draw it. A damaged image inside a page is therefore not found; admin sees it in the preview (2.9).

The process gets no environment variables. A small thread inside it looks every 50 ms how much memory the process uses, because V8 does not limit unpacked bytes: 12 MB became 6 GB. A single page with a picture of about 200 MB or more passes this limit too and is refused. The same thread ends the process when the site is gone.

The 30 s count only the work of the process, not the waiting for storage. With 4 s for each storage request a good file still passed; a step then took up to 24 s.

### 7.4 Publish

Admin sees subject, file name, pages and size, and can open the reader for the uploaded file. In the dialog, `changedClasses` lists the classes whose book changes. The action `publishBook` calls `publishUpload`:

```
transaction (runChange: lock, admin is still active admin)
  file with this ID already published for this subject → success, nothing more (13.5);
    but published as another edition or in the place of another file → academics.staleData (13.6)
  load editions; version differs → academics.staleData
  SELECT … FOR UPDATE on the upload; not ready, removed or older than 24 h → academics.staleData
  replace: same content hash as the current file → books.sameFile
  edition: start year taken → books.yearTaken
  insert file (and edition), set current_file_id, audit entry, delete the upload row
commit
```

The files in the storage are already at their final place. Before the transaction `publishUpload` and `restoreFile` ask the storage for the size of the original: a file that is missing or cut is refused with `books.damaged`, because every reader would get an error. After `staleData` the page reloads its data and still offers the uploaded file, because the upload row was not touched (13.7). The page finds uploads of the subject from the last 24 hours, so this also works after closing it.

`restoreFile`, `updateEdition` and `setEditionHidden` have the same form. A request that changes nothing succeeds without an audit entry. The first edition has no start year, and it cannot get one.

### 7.5 Removing uploads

1. `claimRemoval` sets `removed_at`, if nobody published or removed the upload before. From now on it is unusable.
2. Delete the unfinished parts, the original and the page files.
3. Delete the row. If the storage fails in step 2, the row stays and the next cleanup repeats it.

The row lock in 7.4 and the condition in step 1 make sure that a file is either published or removed. In 60 parallel rounds both never happened. Without `FOR UPDATE` the same test fails.

`removeExpiredUploads` runs once an hour from a timer in `src/instrumentation-node.ts`, first 5 minutes after the start. Two servers may run it at the same time. The same timer can remove old `login_attempts`, which `docs/progress.md` still lists as open.

## 8. Reading

### 8.1 Opening and page requests

`/books/[editionId]` checks the access and gives the reader only `fileId`, `pageCount`, the title and the start page: the saved page, but not more than the number of pages (9.13). It is a dynamic page, so Next.js sends `no-store`.

For each page the reader calls `GET /api/books/files/<fileId>/pages/<n>`. The route checks the access, and streams the page file with `Content-Type: application/pdf`, `Cache-Control: private, no-store` and `X-Accel-Buffering: no`.

| Answer | Reader |
|--------|--------|
| 200 | Shows the page |
| Redirected to `/login` (`response.redirected`) | `location.replace('/login?expired=1')` (10.9). Always with `expired=1`, because the browser also deletes the cookie when the session ends |
| 403 `forbidden` | `location.replace('/403')` |
| 403 `hidden` | Clears the page, shows 4.13 |
| 409 `updated` | Clears the page, shows 10.10 with "فتح الكتاب", which reloads `/books/[editionId]` |
| 503 | 12.6 with "إعادة المحاولة" |
| No connection | 10.6 with "إعادة المحاولة". The controls stay usable |

A page number is bound to a file ID, never to an edition. Two files cannot mix.

### 8.2 The reader

- `pdfjs-dist/legacy/build/pdf.min.mjs` and its worker, loaded only by the reader page: 156 + 394 KB compressed. The legacy build also runs in older phones and costs 0.2 s more. One browser worker for the whole visit. `wasm`, `cmaps`, `standard_fonts` and `iccs` come from `/pdfjs/`, only when a page needs them. (Since 2026-12-28:) the reader asks for this code when it opens, together with the first page and not after it; when it does not arrive, the page asks again and shows the failure.
- One canvas. A page change destroys the document of the last page. Bytes are kept for at most 3 pages: the shown one and 2 ahead (10.4). The pages ahead load one after another once the shown page is ready. A jump cancels them.
- The canvas is as wide as the screen in real pixels. After zooming, the page is drawn again at the new size, up to 16 million pixels, the limit of iPhones. That is an A4 page with 400 dpi, so a normal scan keeps its full quality (9.10).
- Zoom and moving are our own code with pointer events, 1 to 4 times. The page has `touch-action: none` when zoomed, and `pan-y` when not: a page is often higher than the screen, and a finger on it must still scroll. The two page buttons stay at the bottom of the screen, on phones and on computers: a page is higher than both. Not zoomed: a horizontal movement of at least 50 px, wider than high, turns the page. From left to right opens the next page.
- "صفحة كاملة" (9.16): `whole-page.ts` keeps the choice in `localStorage` as one mark, `reader-whole-page`. Nothing about the book or the person is in it, so 7.10 holds. `room()` gives the drawing the height of the window without the page buttons, or null. The frame then has the width that belongs to this height, in the middle of its place, and the zoom works inside it. A press starts at zoom 1. The top of the page goes to the top of the window at the press, with each new page and with another height of the window, not after a zoom.
- `isImageDecoderSupported` stays at the default and is one constant. The value `false` halves the memory (409 / 697 MB) but needs 269 instead of 37 ms per page in Chromium. Change it if the iPhone test of 500 pages fails.
- One page at a time. "الصفحة التالية" is on the left and is disabled on the last page; "الصفحة السابقة" is on the right and is disabled on the first. The left arrow key opens the next page, the right one the previous. No other key alone does something: the keys `+` and `-` for the zoom are gone (WCAG 2.1.4), the zoom has its buttons. While a page loads, "جارٍ تحميل الصفحة…" stands in its place and the controls stay usable.
- Controls: buttons of 44 px, `aria-label` in Arabic, page text in `aria-live="polite"`. `parseDigits` accepts 0123 and ٠١٢٣. The page itself has `role="img"` and the text "صفحة [n] من [count]". A scan has no text for a screen reader.

Gestures, the zoom and the 16 million pixels are not tested; they belong to the implementation and to §15.

### 8.3 Last page

Two seconds after a page is shown, and when the page is hidden (`pagehide`, with `keepalive`), the reader sends `PUT /api/books/editions/<id>/position` with `{ fileId, page }`. The server saves it for the user of the session, only if `fileId` is the current file and the page exists. Last write wins. No page and no function returns the position of another user, also not to admin (9.14). A failure here is silent.

### 8.4 After logout

- Pages and page files are `no-store`. After logout, the back button led to `/login` in both browsers, after a full page load and after a change of page inside the site.
- One function in the reader, `checkAccess()`, asks for the headers of the current page file (`HEAD`). If the answer is a refusal, the canvas is cleared and the reader goes to `/login?expired=1` or shows the message. An answer to `HEAD` has no body, so after a 403 the reader asks once with `GET` for the reason. It runs when the page comes back from the memory of the browser (`pageshow` with `persisted`), when the tab becomes visible again, and one and five seconds after a message from `LogoutButton`: a slow logout can end after the first question (task 42).
- `LogoutButton` sends this message with `BroadcastChannel('session')`, so a book in another tab disappears at once.
- The list "كتبي" and all other pages with a login: `SessionWatch` (foundation-auth, Logout Flow).

The first point is tested. `checkAccess()` is not; the experiment loaded the page again in its place.

## 9. Download

A normal link `<a href="/api/books/files/<fileId>/download">` without the attribute `download`, so that a refusal can show a page.

| Request | Answer |
|---------|--------|
| No `Range` | 200, whole file, `Content-Length` |
| `Range`, and `If-Range` missing or equal to the ETag | 206 with the part |
| `Range` with another `If-Range`, several ranges, or an unknown unit | 200, whole file. The browser starts again |
| `Range` behind the end | 416 |
| `Range`, but the file is no longer current | 409, nothing. Parts of two files are never joined (11.6) |

- The ETag is the file ID in quotes. Its content never changes, so it is a strong ETag.
- The answer is not compressed.
- Each request checks the access again (11.5). A download that already runs is not stopped by a deactivation; the next request is refused.
- An original with another size than in the database is the page `storage`, never a part of the file with the length of the whole.
- The body is streamed with `pipeline`. When the browser goes away, the stream from the storage is closed.

**File name.** "[title or كتاب subject][ - 2026-2027].pdf". The characters `\ / : * ? " < > |` and control and direction characters become "-". At most 100 characters of the title, because file systems allow 255 bytes. Header: `attachment; filename="book.pdf"; filename*=UTF-8''<encoded name>`. Both browsers saved "كتاب الفقه - 2026-2027.pdf".

## 10. Security

### 10.1 Content security policy

**Books need no storage origin and no new directive.** The policy of `src/proxy.ts` stays as it is. Everything comes from the site itself:

| Part of the reader | Covered by |
|--------------------|------------|
| Page files, `wasm`, `cmaps`, `standard_fonts`, upload parts | `default-src 'self'` as `connect-src` |
| Browser worker of pdfjs, from `/_next/static/` | `script-src … 'strict-dynamic'`. `worker-src 'self'` made no difference in both browsers |
| WebAssembly for JPEG 2000 and JBIG2 | Runs inside the worker. Files of `/_next/static/` have no policy, so `'wasm-unsafe-eval'` is not needed. **Whoever adds a policy to these files must allow it there** |
| Page image | Canvas. No `img-src`, no `blob:`, no `frame-src` |
| Download | A plain link. No directive applies |

Do not add `frame-src`, `blob:`, `'unsafe-eval'` or a storage origin for books. The comments in `src/proxy.ts` and in the design of `foundation-auth` that name the storage of the books can go.

Three rules follow from the policy:

1. **`matcher` in `src/proxy.ts`:** add `pdfjs/` to the exceptions, beside `fonts/`. Otherwise these public files get `no-store`, and phones load them again at every visit. `next.config.ts` sends `Cache-Control: public, max-age=31536000, immutable` for `/pdfjs/:path*`. The version is in the path, so an update gets new addresses.
2. **Every page of this spec is dynamic.** In a static page the policy blocks all scripts (seen in the experiment).
3. **No `style` attribute** in HTML made by the server. The reader sets the size of the canvas with JavaScript, which is allowed.

`proxy.ts` also makes Next.js keep each request body in memory, up to 11 MB (`next.config.ts`, for the Word files of `question-bank-exams`), and cut a larger one. Parts of 5 MiB pass. Do not raise the part size.

### 10.2 The points of `docs/security-plan.md`

| Point | Here |
|-------|------|
| Private storage | Private bucket, or a folder outside `public/`. Only the server has the key |
| "Short links" | Stronger: there are no links to the storage at all. Every address of the site works only with the session of a person who may read the book, also a second after it was copied |
| Permission check for each request | §5. Tested with the IDs of others, unknown IDs and replaced files |
| Requests from another site | `hasOwnOrigin()` in the three routes that change data: `Origin` must exist and have the host of the site. Tested: other origin 403, no origin 403 |
| Dangerous uploads | Only admin. Size checked at the start and for every part. Real content checked by opening every page. The separate process keeps a bad file away from the site, with a limit of 30 s. pdfjs runs no scripts of a PDF: the reader draws only the page image, without links, forms or annotations with actions |
| Names of files | Never part of a storage key. Control and direction characters are removed. React escapes the name on pages |
| Leaks in logs | `logUnexpectedError('Book storage, file <id>', error)` of `foundation-auth`: name, code and place, no message |
| Caches | `no-store` on every answer with book content |
| Unsafe packages | Exact versions. An update of `pdfjs-dist` runs all file tests again |

A downloaded original is the file that admin uploaded, with everything inside it. The requirements want it unchanged (3.8), so the site does not clean it. Admin should upload only scans from a trusted source.

### 10.3 Changes to `foundation-auth`

1. `src/proxy.ts`: the exception `pdfjs/`.
2. `tests/unit/auth/authorization-coverage.test.ts` refuses every file in `src/pages/`. It must allow exactly `src/pages/api/books/files/[fileId]/download.ts`, which has its own tests for visitor, wrong user and deactivated user. It must accept `authorizeChange([...])` at the start of a route too. `ANY_ROLE` gets the pages `books/[editionId]` and `books/problem` and the routes for page files and the position.
3. `LogoutButton`: the message of §8.4.
4. `src/instrumentation-node.ts`: the hourly timer (§7.5). `src/lib/config/env.ts`: the variables of §6.2.

## 11. Pages, actions and messages

**Admin list** `/admin/books`, linked from the dashboard: every subject, also stopped ones, with pages, size and date of the last upload, or "لا يوجد كتاب" with "رفع الكتاب"; search, filter "مواد بلا كتاب", pages of 20. A subject with several editions shows the numbers of its newest one. **Admin subject page:** editions, newest first, each with title, start year, state, files, and the buttons of 4.1, 4.8, 4.11 and 4.12; uploads of the last 24 hours that wait for publishing. **"كتبي":** groups of 8.2 and 8.3, each edition with subject, title, pages, "قراءة" and "تحميل ([size] ميغابايت)"; the texts of 8.5, 8.6 and 8.7 where there is no book, a hidden edition or no subject. The lists come from `bookPlaces`, so a list never shows a book that the reader refuses. `src/lib/book-admin/`: `adminBooks({ search, missingOnly, page })`, `subjectBook(subjectId)`; `lists.ts`: `studentBooks(user)` by class, `myBooks(user)` with each subject once per year for teachers, and `bookFinder(user)` for the links of 8.8. Class labels and their order come from `academic-structure`. The links of 8.8 go to `/books/[editionId]`; without a book, the text of 8.5 stands there.

**Server Actions** in `src/app/actions/books.ts`, all for admin, all with Zod: `startBookUpload`, `cancelBookUpload`, `previewBookChange` (the classes for the dialog), `publishBook`, `restoreBookFile`, `updateBookEdition`, `setBookEditionHidden`. The last four are sent only from `ConfirmDialog` with the version of the page (13.4).

**Texts** in the group `books` of `src/lib/i18n/messages/ar.ts`, the only file with Arabic text, exactly as in the requirements: `title`, `none`, `upload`, `filterMissing`, `noResults`, `bookTitle`, `defaultTitle`, `uploading`, `cancelUpload`, `offline`, `checking`, `publish`, `replace`, `replaceHelp`, `addEdition`, `addEditionHelp`, `restore`, `hide`, `show`, `myBooks`, `read`, `download`, `size` ("{size} ميغابايت", for the admin pages), `notUploaded`, `hidden`, `empty`, `nextPage`, `previousPage`, `position`, `goTo`, `pageInvalid`, `zoomIn`, `zoomOut`, `pageLoading`, `pageFailed`, `retry`, `updated`, `openBook`.

| Error key | Text | When |
|-----------|------|------|
| `books.tooLarge` | حجم الملف أكبر من الحد المسموح (500 ميغابايت) | 3.1 |
| `books.notPdf` | الملف ليس بصيغة PDF | 3.2, 3.3 |
| `books.damaged` | الملف تالف أو غير مكتمل. جرّب نسخة أخرى | 3.4 |
| `books.password` | الملف محمي بكلمة مرور. أزل الحماية ثم ارفعه مرة أخرى | 3.5 |
| `books.yearTaken` | توجد طبعة تبدأ من هذا العام. استبدل ملفها بدلًا من ذلك | 4.6 |
| `books.sameFile` | هذا هو الملف الحالي نفسه | 4.9 |
| `books.saveFailed` | تعذّر حفظ الملف. لم يتغيّر الكتاب الحالي. حاول مرة أخرى | 12.5 |
| `books.openFailed` | تعذّر فتح الكتاب الآن. حاول مرة أخرى لاحقًا | 12.6 |
| `books.hidden` | هذا الكتاب غير متاح حاليًا | 4.13 |
| `books.pageInvalid` | أدخل رقمًا بين 1 و[count] | 9.9 |
| `academics.staleData`, `auth.actionForbidden`, `auth.sessionExpired` | Exist already | 13.6, 6.7, 10.9 |

Sizes are shown in whole "ميغابايت", at least 1. New texts that no criterion gives (labels such as the state of an upload, the question before leaving) are written during implementation and shown to the project owner.

**Log entries** for storage failures: a fixed text with the file or upload ID and the page, and the name and code of the error. No address, key, file name or user (12.7).

## 12. Audit entries

Actor, IP address and time come from `runChange`. `details` is `{ subjectId, editionId, old, new }`.

| Action | old | new |
|--------|-----|-----|
| `book_published` | null | file, `startYearId: null`, `title` |
| `book_edition_added` | null | file, `startYearId`, `title` |
| `book_file_replaced`, `book_file_restored` | file | file |
| `book_edition_updated` | `title`, `startYearId` | same |
| `book_edition_hidden`, `book_edition_shown` | `hidden` | `hidden` |

"file" is `{ id, name, sizeBytes, pageCount }`. In names and titles, long numbers are replaced by "…", as in the reasons of `academic-structure`: a file name can contain a phone or ID number.

## 13. Test plan

| Kind | What |
|------|------|
| Unit | `editionFor` (first edition, gaps, same year), `bookVersion`, `parseRange` (all rows of §9), `downloadName` (forbidden characters, 100 characters, direction characters), size text, digits |
| Database | Every constraint and trigger of §4.2; every change with its audit entry; rollback when the audit entry fails; a user who is no longer admin |
| Database, parallel | 8 equal publish requests → 1 file, 1 entry; two admins → one succeeds, one gets `staleData`, and the second upload can still be published; publish against removal, 60 rounds; two cleanups at once |
| Access | One table of users against editions for 5.1 to 5.11 and 6.1 to 6.5, also after "أُضيف بالخطأ", its undo, transfer, deactivation. Each test calls `bookPlaces`, `allowedEdition` and `fileAccess` and expects the same answer |
| Storage | One set of tests for both drivers: parts in any order, repeated, missing; lost answer of the join; byte-identical original; removal. The S3 driver runs against a small S3 server written for the tests, without internet |
| Files | Small generated PDFs: good, wrong `startxref`, owner password, password, not a PDF, empty, cut, no pages, one broken page. Slow storage. A list of 100 million objects, 1.5 GB of unpacked spaces. A process that cannot start must not remove the upload |
| Routes | Every route as visitor, wrong role, other student, deactivated user; IDs that are unknown or no UUID get the same answer as a book of others; headers; `Range`; storage off |
| E2E, Chromium and WebKit at 360 px | On the built site, because two mistakes of the experiment (S3 upload, worker) appeared only there. Upload with lost connection → check → preview → publish → read → jump → zoom → replace while open → download with Arabic name → logout → back. S3 driver, policy active, no violation in the console. Wait for `domcontentloaded`: in WebKit the event `load` was sometimes missing after "back", also between pages without books |
| By hand before the end of the spec | Test book of 10.2 at 1.6 Mbps; the 500-page book; §15 |

The PDF files for tests are generated by a script. The development seed makes a sample book of 12 pages with it (12.9).

## 14. Deployment notes

- **Host.** The download of a large book over a slow connection takes long: 500 MB at 1.6 Mbps is 42 minutes. A server or container without a limit on the length of a response is needed. Vercel ends functions after 300 to 800 s, so large downloads would fail there, and its body limit of 4.5 MB is below our parts. Cloud Run allows 60 minutes.
- **Proxy in front.** Allow bodies of 11 MB (parts of books need 6 MB, the question import 11), no buffering of answers, no limit below 60 minutes for a running answer. It must collect requests before it sends them on, and limit the open requests for each address: because of `proxy.ts`, Next.js keeps up to 11 MB of every unfinished request in memory, before any check of the login. 100 of them used about 700 MB (task 22). The exact settings are in `docs/deployment.md`.
- **Traffic.** Every book passes through the site: storage → site → reader. 100 students who download 150 MB cause 15 GB in each direction.
- **Storage.** Private bucket, a key that may use only this bucket, no public access, no CORS rule. A lifecycle rule that removes unfinished uploads after 2 days, as a second safety.
- **Backup.** Book files need their own backup, together with the database backup (12.10). Originals are enough to rebuild the page files. Restore the database and the files of the same day; a file that is newer than the database does no harm.
- **Disk.** The local driver is allowed in production on a single server with a folder that is backed up.

## 15. Only on real phones

The project owner tests this later: iPhone with Safari, Android with Chrome, and a Windows computer for the file name.

1. Read a 500-page book page by page on an iPhone. If Safari reloads the page, change the decoder constant (§8.2).
2. Zoom with two fingers, move, swipe in both directions, sideways screen.
3. Arabic file name after a download on iPhone, Android and Windows.
4. Lose the connection during a download, and continue.
5. Upload 150 MB or more from the phone, lose the connection, lock the screen, change to another app.
6. Log out, then use the back button and the back gesture in Safari.
7. First page and page change on a slow mobile connection.

## 16. Notes on the requirements

No criterion is wrong or impossible, so no change is proposed. How this design reads some of them:

| Criterion | Reading |
|-----------|---------|
| 1.2 | With several editions, the list shows the numbers of the newest one |
| 3.8 | The original is stored and delivered unchanged. The page files are extra copies of single pages for the reader. Their images are copied without new compression |
| 7.2 | A browser that continues a download without a session gets the status 401, not the login page. Otherwise it would write that page into the PDF. A person who opens the link is redirected |
| 7.11 | It speaks of readers. This design also gives admin no storage address |
| 10.2, 10.3 | Measured for the test book. A page needs about 1 s for each 0.2 MB. A book with 1.6 MB per page (500 MB in 300 pages) needs 8.7 s for a page on this connection. Advice for admin: scan with 200 to 300 dpi, about 0.5 MB per page |

## 17. Requirements coverage

| Requirement | Criterion and part of the design |
|---|---|
| 1 | 1.1 §11 · 1.2 §11, §16 · 1.3 §11 · 1.4 §11 · 1.5 §11 · 1.6 §4.2 (no edition, no rule in other specs) · 1.7 §11, §4.1 · 1.8 §7.1 `updateEdition` · 1.9 §5.1 (the stop of a subject is not read) |
| 2 | 2.1 §7.2 · 2.2 §7.2 · 2.3 §7.2 · 2.4 §7.5 · 2.5 §7.2 · 2.6 §7.2 · 2.7 §7.2 · 2.8 §7.3 · 2.9 §7.4, §5.1 · 2.10 §7.4 · 2.11 §5.1 · 2.12 §7.5 |
| 3 | 3.1 §7.2 · 3.2 §7.2 · 3.3 §7.2 · 3.4 §7.3 · 3.5 §7.3 · 3.6 §7.2, §7.3 · 3.7 §7.3, §7.5 · 3.8 §4.2, §9 |
| 4 | 4.1 §11 · 4.2 §7.2, §7.3 · 4.3 §7.4 · 4.4 §7.1 `target` · 4.5 §5.1 `editionFor` · 4.6 §7.4, §4.1 · 4.7 §7.1 `changedClasses` · 4.8 §7.1 `updateEdition` · 4.9 §7.4, D8 · 4.10 §4.2 · 4.11 §7.4, §5.1 · 4.12 §7.1 `setEditionHidden` · 4.13 §5.1, §8.1 · 4.14 §7.4 |
| 5 | 5.1 §5.1 · 5.2 §5.1 · 5.3 §5.1 · 5.4 §5.1 · 5.5 §5.1 · 5.6 §5.1 · 5.7 §5.1 · 5.8 §5.1 · 5.9 §5.1 · 5.10 §5.1 · 5.11 §5.1 (nothing is stored about the access) |
| 6 | 6.1 §5.1 · 6.2 §5.1 · 6.3 §5.1 · 6.4 §5.1 · 6.5 §5.1 · 6.6 §5.2 · 6.7 §5.2 |
| 7 | 7.1 §5 · 7.2 §5.2, §16 · 7.3 §5.1 · 7.4 §5.2 · 7.5 §5.1, §5.2 · 7.6 §5.2 · 7.7 §5.1 · 7.8 §8.4 · 7.9 §8.1, §9 · 7.10 §8.1, §8.2 · 7.11 D2, §10 |
| 8 | 8.1 §11 · 8.2 §11 · 8.3 §11 · 8.4 §11 · 8.5 §11 · 8.6 §5.1, §11 · 8.7 §11 · 8.8 §11 |
| 9 | 9.1 §8.2 · 9.2 §8.2 · 9.3 §8.2 · 9.4 §8.2 · 9.5 §8.2 · 9.6 §8.2 · 9.7 §8.2 · 9.8 §8.2 · 9.9 §8.2, §11 · 9.10 §8.2 · 9.11 §8.2 · 9.12 §8.3 · 9.13 §8.1 · 9.14 §8.3 · 9.15 §8.2, §15 · 9.16 §8.2 |
| 10 | 10.1 D1 · 10.2 §2 · 10.3 §2 · 10.4 §8.2 · 10.5 §8.2 · 10.6 §8.1 · 10.7 §2, §8.2, §15 · 10.8 §8.1 (no address expires) · 10.9 §8.1 · 10.10 §8.1, D5 |
| 11 | 11.1 §9 · 11.2 §9 · 11.3 §9 · 11.4 §9, §15 · 11.5 §9 · 11.6 §9, D5 |
| 12 | 12.1 §6, §13 · 12.2 §6 · 12.3 §6.2 · 12.4 §6, §14 · 12.5 §7.2, §7.3 · 12.6 §8.1, §9 · 12.7 §11 · 12.8 §6.2 · 12.9 §13 · 12.10 §14 |
| 13 | 13.1 §12 · 13.2 §12 · 13.3 §7.4 · 13.4 §11 · 13.5 §7.4 · 13.6 §7.4, D9 · 13.7 §7.4 |

## 18. Dependencies, risks

**Needed from `academic-structure`:** the tables `subjects`, `academic_years`, `classes`, `class_subjects`, `offerings`, `teacher_assignments`, `enrollment_moves`; `loadStudents`, `subjectsByClass`, `taughtSubjects`, `membershipStatus`; `runChange`, `fail`, `Outcome`, `ChangeContext`, `authorizeChange`; `fromColumn`, `Day`; the SQL function `refuse_history_change()`; `Pagination`, `StatusBadge` and `ConfirmDialog` with content; the text `academics.staleData`. `taughtSubjects` had only a signature when this was written, so the tests use a stand-in for it.

**Risks, most serious first**

1. **Memory of iPhones with 500 pages (10.7).** Computers settle at 0.9 to 1.5 GB, and only a real iPhone shows its limit. The slower decoder halves it. If that is not enough: make smaller page images at upload.
2. **Host.** A host with short time limits breaks large downloads (§14). Choose the host with this in mind.
3. **`extractPages` of pdfjs is young.** It worked for all test files, including JPEG 2000 and JBIG2. Real scans from the academy must be tried before the release. If a good book is refused, printing it to a new PDF usually helps.
4. **Download on iPhones.** WebKit on a computer did not continue a cut download. The user may have to start again.
5. **Traffic.** All books pass through the site (§14).
6. **`aws4fetch` gets few updates.** It is small and only `s3.ts` uses it. The AWS package can replace it there.
