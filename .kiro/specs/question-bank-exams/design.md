# Design Document

**Status:** approved, 2026-12-27. Requirements: [requirements.md](requirements.md) (147 criteria). Builds on [foundation-auth](../foundation-auth/design.md) (FA), [academic-structure](../academic-structure/design.md) (AS), [books-library](../books-library/design.md) (BL) and [lectures-attendance](../lectures-attendance/design.md) (LA).

Numbers such as 12.6 are criteria of the requirements. "§7" is a section of this document, "AS §7" one of that design. Criteria of later specs have their letters: ET 13.4, PE 7.8, RP 5.5, GR 7.4. Code blocks were type-checked and run on PostgreSQL 16.16 with Prisma 7.10.1 and Next.js 16.5.3. §15 says what was tested and what was not.

## 1. Overview and key decisions

Every change is a Server Action with one operation, one transaction, warnings and an audit entry, as in AS. Only the upload of a Word file is a route handler. Three things carry the spec: versions of questions that never change, one lock order, and one SQL definition of "released".

| # | Decision | Reason |
|---|----------|--------|
| D1 | Released = `released_at` is written, **or** the conditions of 12.1 are true now. Before every change of an exam the lock writes `released_at` if the conditions are already true | "Once released, it stays released" without a job and without an action by admin. Nothing can forget it, because no change is possible without this lock (§7) |
| D2 | A student sees results = released **and** no own makeup exam that has not ended | One rule for a makeup exam before and after the release (12.3) |
| D3 | A question points to its current version. An exam question points to the version that it got | 4.3 and 8.9 need no copy of a text. A correction for one exam only is a version that the bank does not point to |
| D4 | Each option has a key from 1 to 4 that belongs to its meaning, not to its place. Answers of students store the key. The keys of a new question are a random order | 10.6. Random, so that they do not show the original order (ET 13.4) |
| D5 | The correct answer and the difficulty are in their own table, `answer_keys` | A query for students cannot send them by mistake: it would need another table. Prisma's `omit` was tried first; its types are lost inside `$transaction` |
| D6 | Locks: subject row, then exam row. Not the lock `academic-structure` | Work in one bank never stops another bank or the classes. Starting an exam takes only `FOR SHARE` on the exam, so starts do not wait for each other (§6) |
| D7 | An own reader for .docx, about 300 lines, on `yauzl` (ZIP) and `saxes` (XML) | `mammoth` drops what 5.6, 5.11 and 5.12 need: numbering formats, equations and tracked paragraph marks, and it has no limit for unpacked data (§4) |
| D8 | The preview of an import is one row with JSON. Its ID becomes the ID of the import | Confirming twice imports once. Deleting the preview is one row |
| D9 | No worker thread and no extension of PostgreSQL | 5,000 questions: 1.3 s for the preview without blocking the server, 2 to 9 ms for a search (§3.3, §4.5) |
| D10 | The questions before the exam have their own table without any relation to the bank. Every edit is a new row; the old row stays only if somebody answered it | 16.6 and 16.7 with one table |
| D11 | Times of exams are moments (`timestamptz`), not a Hebron day and time as for lectures | Comparing, adding 24 hours and the timer of ET need a moment. The form converts Hebron times. The difference to LA D1: if a law changes the clocks after the exam was planned, admin must check the times of future exams |
| D12 | A second font only for questions with Quran signs | IBM Plex Sans Arabic draws the verse number beside ۝ and draws ﷻ wrongly (§3.4) |

**Files**

```
src/lib/question-bank/
├── index.ts            # Public API
├── text.ts             # Cleaning, search text, keys for duplicates, limits. Pure
├── content.ts          # Checks of 3.3, option keys. Pure
├── locks.ts            # lockBank, mayUseBank. Not in index.ts, because browser code may import that
├── outcome.ts          # SaveOutcome, the third answer of §8.1. Only types
└── operations.ts       # createQuestion, editQuestion, setHidden
src/lib/question-import/
├── index.ts
├── read-docx.ts        # .docx to lines
├── parse-questions.ts  # Lines to questions. Pure
├── preview.ts          # Compares with the bank, selection, totals, filters and pages of a preview. Pure
└── operations.ts       # prepareImport, getPreview, importQuestions, hideImport, deleteOldPreviews
src/lib/exams/
├── index.ts
├── access.ts           # Lock of an exam, rights and the common beginning of every operation
├── rules.ts            # States, dates, what is missing, merging of settings. Pure
├── filter.ts           # The filters of the lists in the address, and the current semester (13.1). Pure
├── operations.ts       # Exams: creating, settings, states
├── questions.ts        # The questions of an exam
├── corrections.ts      # New and corrected questions in an exam: together with the bank
├── input.ts            # Dates, percentages and points from the forms
├── makeups.ts          # Makeup exams, rejecting requests. Only admin
├── request-makeup.ts   # The request of a student. Reaches no file that reads answer_keys
├── note.ts             # The check of a reason and of a note
├── intro.ts            # Questions before the exam: saving
└── intro-rules.ts      # Their checks, and whether an answer is complete (16.3). Pure, also for spec 7
src/lib/db/queries/
├── exam-attempts.ts        # Of spec 7. 10.12 and 16.7: startedStudents, answeredIntro
├── exam-changes.ts         # The reads and writes of the operations, also the locks
├── makeups.ts              # Makeup exams and requests, also the own request of a student
├── exam-questions.ts       # The questions of an exam as rows, without texts and answers
├── exam-intro.ts           # Questions before the exam
├── exam-release.ts         # The one definition of "released" (§7). Also for specs 7 to 10
├── practice-questions.ts   # 12.6. For spec 10
├── exam-view.ts            # Questions as a student may see them
├── question-versions.ts    # The questions and versions that the operations read and write. Reads answer_keys: staff only
├── question-imports.ts     # Previews and imports. With the correct answers: admin only
├── question-bank.ts        # Bank pages, random selection. Reads answer_keys: staff only
└── exam-pages.ts           # Exam lists, exam page, requests for admin. Reads answer_keys: staff only
src/app/api/subjects/[id]/question-imports/route.ts
src/app/actions/{question-bank,question-import,exams,makeups,exam-intro}.ts
src/components/question-bank/   # QuestionText, QuestionCard, QuestionForm, BankFilters, ImportPreview
src/components/exams/           # ExamCard, ExamSettings, ExamQuestions, QuestionPicker, IntroForm, MakeupForm, MakeupRequest
```

`lib/exams` imports `lib/question-bank` and `lib/academics`, never the other way round. `createOfficialExams` is in `lib/academics/official-exams.ts` (§8.4).

**New packages**

| Package | Facts on npm, 2026-12-27 | Why |
|---------|------|-----|
| `yauzl` 3.4.0 | MIT, one dependency (`pend`), released 2026-06, 68 million downloads a week. One known hole, CVE-2026-31988 in 3.2.0, fixed in 3.2.1 | Reads one entry of a ZIP file as a stream, so the real size can be counted. Node.js has no ZIP reader |
| `saxes` 6.0.0 | ISC, one dependency (`xmlchars`), released 2021-11, 174 million downloads a week, no known hole. Already installed as a part of `jsdom` | Strict XML as a stream. It loads nothing and knows no own entities |
| `@types/yauzl` | Development only | Types |

`npm audit --omit=dev` finds 0 problems with both. Not chosen: `mammoth` (D7; also CVE-2025-11849 and CVE-2026-105219), `adm-zip`, `fast-xml-parser`, `@xmldom/xmldom` and `unzipper` (many recent holes), `fflate` (one ZIP hole), `officeparser` (38 MB).

## 2. Data model

### 2.1 Prisma schema additions

```prisma
enum Difficulty {
  EASY // سهل
  MEDIUM // متوسط
  HARD // صعب
}

enum ExamType {
  MIDTERM
  FINAL
  ADDITIONAL
  DEMO
}

enum ExamQuestionState {
  IN
  DROPPED // Taken out before the first start, as if it had never been there
  REMOVED // Taken out by a correction. Admin still sees it with the answers
}

enum MakeupDecision {
  ACCEPTED
  REJECTED
}

enum IntroType {
  OPEN // سؤال مفتوح
  CHECKBOXES // مربعات اختيار
}

// One question of the bank of a subject. The texts are in the versions.
// exact_key, similar_key and search_text belong to the current version and come only from questionKeys()
model Question {
  id           String    @id @db.Uuid // From the form or the import, so sending it twice saves it once
  subjectId    String    @map("subject_id") @db.Uuid
  version      Int // The current version in the bank
  exactKey     String    @map("exact_key") // 3.7
  similarKey   String    @map("similar_key") // 3.8
  searchText   String    @map("search_text") // 2.5
  hiddenAt     DateTime? @map("hidden_at") @db.Timestamptz(3)
  addedById    String    @map("added_by_id") @db.Uuid
  importId     String?   @map("import_id") @db.Uuid
  importNumber Int?      @map("import_number") // Place in the file
  createdAt    DateTime  @map("created_at") @db.Timestamptz(3)
  updatedAt    DateTime  @updatedAt @map("updated_at") @db.Timestamptz(3)

  subject        Subject           @relation(fields: [subjectId], references: [id], onDelete: Restrict)
  addedBy        User              @relation("QuestionAuthor", fields: [addedById], references: [id], onDelete: Restrict)
  import         QuestionImport?   @relation(fields: [importId], references: [id], onDelete: Restrict)
  currentVersion QuestionVersion   @relation("CurrentVersion", fields: [id, version], references: [questionId, number], onDelete: Restrict, onUpdate: Restrict)
  versions       QuestionVersion[] @relation("AllVersions")

  @@unique([subjectId, exactKey])
  @@unique([id, version]) // Prisma needs it for the relation to the current version
  @@index([subjectId, createdAt])
  @@index([importId])
  @@map("questions")
}

// Never changed or deleted. The correct answer is not here, so no query can send it by mistake (§9)
model QuestionVersion {
  questionId    String     @map("question_id") @db.Uuid
  number        Int // 1, 2, 3 …
  text          String
  options       String[] // Four texts in the order أ, ب, ج, د
  optionKeys    Int[]      @map("option_keys") @db.SmallInt // The key of each option. An answer of a student stores the key
  exactKey      String     @map("exact_key") // 5.11 also finds earlier versions
  similarKey    String     @map("similar_key")
  onlyForExamId String?    @map("only_for_exam_id") @db.Uuid // A correction that was not made in the bank (10.4)
  savedById     String     @map("saved_by_id") @db.Uuid
  createdAt     DateTime   @map("created_at") @db.Timestamptz(3)

  question      Question       @relation("AllVersions", fields: [questionId], references: [id], onDelete: Restrict)
  currentOf     Question?      @relation("CurrentVersion")
  onlyForExam   Exam?          @relation(fields: [onlyForExamId], references: [id], onDelete: Restrict)
  savedBy       User           @relation("VersionAuthor", fields: [savedById], references: [id], onDelete: Restrict)
  answerKey     AnswerKey?
  examQuestions ExamQuestion[]

  @@id([questionId, number])
  @@index([exactKey])
  @@map("question_versions")
}

// What a student must not know before the release. Only the code for staff and for results reads this table (§9)
model AnswerKey {
  questionId String     @map("question_id") @db.Uuid
  number     Int
  correctKey Int        @map("correct_key") @db.SmallInt // One of option_keys
  difficulty Difficulty

  questionVersion QuestionVersion @relation(fields: [questionId, number], references: [questionId, number], onDelete: Restrict)

  @@id([questionId, number])
  @@map("answer_keys")
}

model QuestionImport {
  id          String   @id @db.Uuid // The ID of the preview, so confirming twice imports once
  subjectId   String   @map("subject_id") @db.Uuid
  fileName    String   @map("file_name")
  fileHash    String   @map("file_hash") // SHA-256, for 6.10
  count       Int
  createdById String   @map("created_by_id") @db.Uuid
  createdAt   DateTime @map("created_at") @db.Timestamptz(3)

  subject   Subject    @relation(fields: [subjectId], references: [id], onDelete: Restrict)
  createdBy User       @relation(fields: [createdById], references: [id], onDelete: Restrict)
  questions Question[]

  @@index([subjectId, createdAt])
  @@map("question_imports")
}

// Read from a Word file, not saved in the bank yet. Deleted after the import or within 24 hours
model ImportPreview {
  id          String   @id @default(uuid()) @db.Uuid
  subjectId   String   @map("subject_id") @db.Uuid
  createdById String   @map("created_by_id") @db.Uuid
  fileName    String   @map("file_name")
  fileHash    String   @map("file_hash")
  items       Json // FileItem[]
  createdAt   DateTime @map("created_at") @db.Timestamptz(3)

  subject   Subject @relation(fields: [subjectId], references: [id], onDelete: Cascade)
  createdBy User    @relation(fields: [createdById], references: [id], onDelete: Cascade)

  @@index([createdAt])
  @@map("import_previews")
}

model Exam {
  id               String    @id @default(uuid()) @db.Uuid
  offeringId       String    @map("offering_id") @db.Uuid
  type             ExamType
  name             String? // Null for the midterm and the final: their name is their type (7.4)
  percentage       Decimal   @db.Decimal(5, 2) // `grades` changes it later
  startsAt         DateTime? @map("starts_at") @db.Timestamptz(3)
  endsAt           DateTime? @map("ends_at") @db.Timestamptz(3)
  durationMinutes  Int?      @map("duration_minutes") @db.SmallInt
  shuffleQuestions Boolean   @default(false) @map("shuffle_questions")
  shuffleOptions   Boolean   @default(false) @map("shuffle_options")
  publishedAt      DateTime? @map("published_at") @db.Timestamptz(3) // Null: draft. The last publishing or restoring
  cancelledAt      DateTime? @map("cancelled_at") @db.Timestamptz(3)
  releasedAt       DateTime? @map("released_at") @db.Timestamptz(3) // Written by lockExam() only. Null does not mean "not released" (§7)
  correctedAt      DateTime? @map("corrected_at") @db.Timestamptz(3) // The last `exam_corrected`
  createdById      String?   @map("created_by_id") @db.Uuid // Null: with the offering
  createdAt        DateTime  @map("created_at") @db.Timestamptz(3)
  updatedAt        DateTime  @updatedAt @map("updated_at") @db.Timestamptz(3)

  offering       Offering            @relation(fields: [offeringId], references: [id], onDelete: Restrict)
  createdBy      User?               @relation(fields: [createdById], references: [id], onDelete: Restrict)
  questions      ExamQuestion[]
  makeups        ExamMakeup[]
  requests       MakeupRequest[]
  introQuestions ExamIntroQuestion[]
  corrections    QuestionVersion[]

  @@index([offeringId])
  @@index([startsAt])
  @@map("exams")
}

model ExamQuestion {
  id              String            @id @default(uuid()) @db.Uuid // Random, so it says nothing about the order
  examId          String            @map("exam_id") @db.Uuid
  questionId      String            @map("question_id") @db.Uuid
  version         Int
  position        Int
  points          Decimal           @db.Decimal(5, 2)
  state           ExamQuestionState @default(IN)
  addedAt         DateTime          @map("added_at") @db.Timestamptz(3)
  textCorrectedAt DateTime?         @map("text_corrected_at") @db.Timestamptz(3) // Text or option, never only the correct answer
  updatedAt       DateTime          @updatedAt @map("updated_at") @db.Timestamptz(3)

  exam            Exam            @relation(fields: [examId], references: [id], onDelete: Restrict)
  questionVersion QuestionVersion @relation(fields: [questionId, version], references: [questionId, number], onDelete: Restrict)

  @@unique([examId, questionId]) // 8.11
  @@unique([id, examId]) // Target for the answers of spec 7
  @@index([questionId, version])
  @@map("exam_questions")
}

model ExamMakeup {
  id          String    @id @default(uuid()) @db.Uuid
  examId      String    @map("exam_id") @db.Uuid
  studentId   String    @map("student_id") @db.Uuid
  startsAt    DateTime  @map("starts_at") @db.Timestamptz(3)
  endsAt      DateTime  @map("ends_at") @db.Timestamptz(3)
  withdrawnAt DateTime? @map("withdrawn_at") @db.Timestamptz(3)
  createdById String    @map("created_by_id") @db.Uuid
  createdAt   DateTime  @map("created_at") @db.Timestamptz(3)
  updatedAt   DateTime  @updatedAt @map("updated_at") @db.Timestamptz(3)

  exam      Exam           @relation(fields: [examId], references: [id], onDelete: Restrict)
  student   User           @relation("MakeupStudent", fields: [studentId], references: [id], onDelete: Restrict)
  createdBy User           @relation("MakeupAdmin", fields: [createdById], references: [id], onDelete: Restrict)
  request   MakeupRequest?

  @@unique([id, examId, studentId]) // Target for the attempts of spec 7
  @@index([examId, studentId])
  @@index([studentId])
  @@map("exam_makeups")
}

model MakeupRequest {
  id          String          @id @default(uuid()) @db.Uuid
  examId      String          @map("exam_id") @db.Uuid
  studentId   String          @map("student_id") @db.Uuid
  reason      String // Only for admin and this student
  decision    MakeupDecision? // Null: undecided
  note        String? // Only for admin and this student
  decidedAt   DateTime?       @map("decided_at") @db.Timestamptz(3)
  decidedById String?         @map("decided_by_id") @db.Uuid
  makeupId    String?         @unique @map("makeup_id") @db.Uuid
  createdAt   DateTime        @map("created_at") @db.Timestamptz(3)
  updatedAt   DateTime        @updatedAt @map("updated_at") @db.Timestamptz(3)

  exam      Exam        @relation(fields: [examId], references: [id], onDelete: Restrict)
  student   User        @relation("RequestStudent", fields: [studentId], references: [id], onDelete: Restrict)
  decidedBy User?       @relation("RequestDecider", fields: [decidedById], references: [id], onDelete: Restrict)
  makeup    ExamMakeup? @relation(fields: [makeupId], references: [id], onDelete: Restrict)

  @@unique([examId, studentId]) // 11.7
  @@index([createdAt])
  @@map("makeup_requests")
}

// "أسئلة قبل الامتحان". Not questions of the exam: another table, other names, no relation to the bank.
// A row never changes its content. An edit makes a new row; the old one stays only if somebody answered it
model ExamIntroQuestion {
  id        String    @id @default(uuid()) @db.Uuid
  seriesId  String    @map("series_id") @db.Uuid // The same for all versions of one question
  examId    String    @map("exam_id") @db.Uuid
  position  Int
  type      IntroType
  text      String
  boxes     String[] // Empty for an open question
  required  Boolean
  retiredAt DateTime? @map("retired_at") @db.Timestamptz(3)
  createdAt DateTime  @map("created_at") @db.Timestamptz(3)

  exam Exam @relation(fields: [examId], references: [id], onDelete: Restrict)

  @@index([examId])
  @@map("exam_intro_questions")
}
```

Relations to add on the other side: `User` (author of questions and versions, imports, previews, exams, makeup exams as student and as admin, requests as student and as decider), `Subject` (questions, imports, previews) and `Offering` (`exams`).

### 2.2 Raw SQL

A second migration directly behind the generated one. `prisma migrate diff` finds no difference afterwards. The last step was tested on a database with offerings from before this spec.

```sql
-- 1. The question and its first version point to each other, so this key is checked at the end of the transaction
ALTER TABLE questions ALTER CONSTRAINT questions_id_version_fkey DEFERRABLE INITIALLY DEFERRED;

-- 2. Duplicates that must be impossible, also for parallel requests
CREATE UNIQUE INDEX exams_one_midterm_and_final ON exams (offering_id, type) WHERE type IN ('MIDTERM', 'FINAL');
CREATE UNIQUE INDEX exams_name ON exams (offering_id, name) WHERE cancelled_at IS NULL AND name IS NOT NULL;
CREATE UNIQUE INDEX exam_intro_questions_one_current ON exam_intro_questions (series_id) WHERE retired_at IS NULL;

-- 3. Small partial indexes for the release check and for the lists of admin
CREATE INDEX exam_makeups_valid ON exam_makeups (exam_id, ends_at) WHERE withdrawn_at IS NULL;
CREATE INDEX makeup_requests_undecided ON makeup_requests (exam_id) WHERE decision IS NULL;

-- 4. Values. Prisma leaves its lists nullable, and a check accepts NULL
ALTER TABLE question_versions ALTER options SET NOT NULL, ALTER option_keys SET NOT NULL;
ALTER TABLE exam_intro_questions ALTER boxes SET NOT NULL;
ALTER TABLE question_versions
  ADD CONSTRAINT question_versions_text CHECK (text <> '' AND char_length(text) <= 2000),
  ADD CONSTRAINT question_versions_options CHECK (
    cardinality(options) = 4 AND array_position(options, NULL) IS NULL AND array_position(options, '') IS NULL
    AND greatest(char_length(options[1]), char_length(options[2]), char_length(options[3]), char_length(options[4])) <= 500
  ),
  ADD CONSTRAINT question_versions_keys CHECK (
    cardinality(option_keys) = 4 AND option_keys @> '{1,2,3,4}'::smallint[]
  ),
  ADD CONSTRAINT question_versions_number CHECK (number >= 1);
ALTER TABLE answer_keys ADD CONSTRAINT answer_keys_correct CHECK (correct_key BETWEEN 1 AND 4);
ALTER TABLE questions
  ADD CONSTRAINT questions_import CHECK (num_nonnulls(import_id, import_number) IN (0, 2));
ALTER TABLE exams
  ADD CONSTRAINT exams_name_by_type CHECK ((type IN ('MIDTERM', 'FINAL')) = (name IS NULL) AND name <> '' AND name = btrim(name)),
  ADD CONSTRAINT exams_percentage CHECK (percentage BETWEEN 0 AND 100 AND (type <> 'DEMO' OR percentage = 0)),
  ADD CONSTRAINT exams_dates CHECK (ends_at > starts_at),
  ADD CONSTRAINT exams_duration CHECK (
    duration_minutes BETWEEN 1 AND 600 AND duration_minutes * interval '1 minute' <= ends_at - starts_at
  ),
  ADD CONSTRAINT exams_published_complete CHECK (
    published_at IS NULL OR num_nonnulls(starts_at, ends_at, duration_minutes) = 3
  );
ALTER TABLE exam_questions
  ADD CONSTRAINT exam_questions_points CHECK (points > 0 AND points <= 100);
ALTER TABLE exam_makeups ADD CONSTRAINT exam_makeups_dates CHECK (ends_at > starts_at);
ALTER TABLE makeup_requests
  ADD CONSTRAINT makeup_requests_reason CHECK (reason <> '' AND char_length(reason) <= 500 AND char_length(note) <= 500),
  ADD CONSTRAINT makeup_requests_decision CHECK (
    num_nonnulls(decision, decided_at, decided_by_id) IN (0, 3)
    AND (makeup_id IS NOT NULL) = (decision IS NOT DISTINCT FROM 'ACCEPTED')
    AND (note IS NULL OR decision IS NOT DISTINCT FROM 'REJECTED')
  );
ALTER TABLE exam_intro_questions
  ADD CONSTRAINT exam_intro_questions_text CHECK (text <> '' AND char_length(text) <= 2000),
  ADD CONSTRAINT exam_intro_questions_boxes CHECK (
    CASE type WHEN 'OPEN' THEN cardinality(boxes) = 0
    ELSE cardinality(boxes) BETWEEN 1 AND 10 AND array_position(boxes, NULL) IS NULL AND array_position(boxes, '') IS NULL END
  );

-- 5. History is never deleted, and versions never change. The function exists since academic-structure
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['questions', 'question_versions', 'answer_keys', 'question_imports', 'exams', 'exam_questions',
    'exam_makeups', 'makeup_requests'] LOOP
    EXECUTE format('CREATE TRIGGER refuse_delete BEFORE DELETE ON %I
      FOR EACH ROW EXECUTE FUNCTION refuse_history_change()', t);
    EXECUTE format('CREATE TRIGGER refuse_truncate BEFORE TRUNCATE ON %I
      FOR EACH STATEMENT EXECUTE FUNCTION refuse_history_change()', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['question_versions', 'answer_keys', 'question_imports'] LOOP
    EXECUTE format('CREATE TRIGGER refuse_update BEFORE UPDATE ON %I
      FOR EACH ROW EXECUTE FUNCTION refuse_history_change()', t);
  END LOOP;
END;
$$;
-- Deleting is allowed here until somebody answered: then the foreign key of spec 7 refuses it
CREATE TRIGGER refuse_new_content BEFORE UPDATE OF series_id, exam_id, type, text, boxes, required ON exam_intro_questions
  FOR EACH ROW EXECUTE FUNCTION refuse_history_change();

-- 6. The search compares bytes, which is faster and does not depend on the language of the server
ALTER TABLE questions ALTER COLUMN search_text TYPE text COLLATE "C";

-- 7. Midterm and final for the offerings that exist already (7.1), with their audit entries (15.1)
WITH added AS (
  INSERT INTO exams (id, offering_id, type, percentage, created_at, updated_at)
  SELECT gen_random_uuid(), o.id, t.type, 40, now(), now()
  FROM offerings o CROSS JOIN (VALUES ('MIDTERM'::"ExamType"), ('FINAL')) AS t (type)
  RETURNING id, offering_id, type
)
INSERT INTO audit_logs (id, action, details, created_at)
SELECT gen_random_uuid(), 'exam_created', jsonb_build_object(
  'automatic', true, 'examId', id, 'offeringId', offering_id, 'type', type, 'percentage', '40'), now()
FROM added;

-- Nothing searches these columns, and with 100,000 questions ANALYZE needs 15 s for them and 0.7 s without
ALTER TABLE question_versions ALTER text SET STATISTICS 0, ALTER options SET STATISTICS 0;
```

### 2.3 Notes

- **Nothing in the exam tables is ever deleted** (4.7, 10.11). Only two tables allow it: `import_previews` (6.12) and `exam_intro_questions` without answers (16.7).
- `exam_questions.state`: `DROPPED` was taken out before the first start and counts nowhere. If the question is added again, the row is used again, with a new version, place and 1 point. `REMOVED` was taken out by a correction: the students saw it, so it stays with their answers, and can come back with "تراجع".
- `position` has no unique index: two rows change places in two updates. The order is `position, id`.
- `corrected_at` of the exam is the time of the last `exam_corrected`, for RP 5.5. `text_corrected_at` of the exam question changes only when a text changes, for ET 8.2 and 8.5.
- The midterm and the final have no name. Their name is the text of their type, so it can never be different (7.4, 7.6). Another exam cannot take one of these two names.

## 3. Text, search and font

### 3.1 The exact text

The stored text is what the user entered. `cleanText()` does only two things: it changes the line break `\r\n` into `\n`, and removes spaces and empty lines at the beginning and end (3.5). There is no Unicode normalisation of the stored text, no `normalizeName()` and no Prisma filter. Pages show it as normal React text in an element with `white-space: pre-wrap`, `overflow-wrap: anywhere` and `dir="auto"`, so `<b>` is plain text (3.6).

Two inputs are refused with `academics.staleData`, because PostgreSQL cannot keep them as they are: the character U+0000 and half of a surrogate pair. A browser never sends them.

Tested in Chromium with a production build through form, action, database and page: 20 texts typed and pasted, with both orders of shadda and fatha, Quran marks, invisible direction marks, tabs, double spaces, several lines, emoji and `<script>`. All came back equal, character by character.

### 3.2 One function for everything that is calculated from a text

```typescript
/** Spaces and lines of any kind are \s. These signs have no shape at all */
const INVISIBLE = '\\u00AD\\u034F\\u061C\\u180E\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u2069\\uFE00-\\uFE0F\\uFEFF'
const invisible = new RegExp(`[${INVISIBLE}]`, 'gu')
/** Every combining mark: tashkeel, dagger alef, Quran marks. Then the Quran signs that are no combining marks, and tatweel */
const MARKS = '\\p{M}\\u0640\\u06DD\\u06DE\\u06E5\\u06E6\\u06E9'
const marks = new RegExp(`[${MARKS}]`, 'gu')

/** What the parts of a Word file may contain between their letters (5.3) */
export const IGNORED = new RegExp(`[${MARKS}${INVISIBLE}]`, 'u')

/** The text without what 3.5 removes, and with one kind of line break. Nothing else ever changes a stored text */
export const cleanText = (text: string): string => text.replaceAll('\r\n', '\n').trim()

/** True for a text without anything to see, for example only spaces and direction marks */
export const isBlank = (text: string): boolean => text.replace(invisible, '').trim() === ''

/** For 3.7: only extra spaces and invisible characters do not count */
const exact = (text: string): string => text.replace(invisible, '').replace(/\s+/gu, ' ').trim()

/** Only for 3.8: the saved keys were made with it, so it stays as it is. NFKC also turns letters that were copied from a PDF into normal ones, and U+0627 U+0654 into one sign */
export const looseText = (text: string): string =>
  text.normalize('NFKC').replace(invisible, '').replace(marks, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
    .toLowerCase().replace(/\s+/gu, ' ').trim()

const hash = (value: string): string => createHash('sha256').update(value).digest('hex')

export type QuestionTexts = { text: string; options: readonly string[] }
export type QuestionKeys = { exactKey: string; similarKey: string; searchText: string }

/** The one place that calculates the three columns for duplicates and the search */
export function questionKeys({ text, options }: QuestionTexts): QuestionKeys {
  return {
    exactKey: hash(JSON.stringify([exact(text), ...options.map(exact).sort()])),
    similarKey: hash(looseText(text).replaceAll(' ', '')),
    searchText: [text, ...options].map(foldText).join('\n'),
  }
}

/** Every word must be found somewhere. Empty: no search */
export const searchWords = (query: string): string[] =>
  [...new Set(foldText(query).split(' ').filter(Boolean))].slice(0, 10)

/** 3.4 and 3.3: options that look the same. Tashkeel makes a difference */
export const hasEqualOptions = (options: readonly string[]): boolean => new Set(options.map(exact)).size < options.length

/** Characters as people count them in the database: code points, not UTF-16 units */
export const lengthOf = (text: string): number => [...text].length

export const MAX_TEXT = 2000
export const MAX_OPTION = 500
```

- `exact_key` belongs to 3.7: text plus the four options in any order. The unique index makes a second one impossible, also for two requests at the same moment.
- `similar_key` belongs to 3.8: only the text, without spaces, tashkeel, tatweel and forms of hamza.
- A version keeps both keys: 5.11 also finds earlier versions.
- Changing this function later needs a script that calculates the columns of `questions` again. Versions never change, so the script must allow it for this one update.

### 3.3 Search

`foldText()` in `src/lib/arabic` is the one rule for every search in the site. It joins more letters than `looseText`: also ى and ي, ة and ه, ؤ and و, ئ and ي. The migration `arabic_search` changed the saved `search_text`.

Each word of the search must be a part of `search_text`, in any order: `strpos(q.search_text, $word) > 0`, at most 10 words. No `LIKE`, so `%` and `_` are normal characters. Filters are conditions of the same query, and `count(*) OVER ()` gives the total.

Measured with 100,000 questions in 20 banks, 5,000 of them in this bank, and 6,000 exam questions:

| Query on the server | Median | Slowest |
|---|---|---|
| First page, last page | 8 ms | 40 ms, the first query of all |
| One word, two letters, three words, nothing found | 2 to 5 ms | 11 ms |
| Teacher, word, "not used", easy | 4 ms | 6 ms |
| The same count with `pg_trgm` and a GIN index | 1 ms instead of 2 ms | 21 ms |

`pg_trgm` saves 1 ms, needs 110 MB for its index and does not help with two letters. It is a trusted extension that most hosts offer, but the site does not need it, so a host without it is no problem.

The search words are not in the URL. They go into a cookie of the page like those of the account list (`search-cookie.ts`), because they are parts of question texts and addresses end up in logs (12.7). One cookie for each area, `admin-question-search` and `teacher-question-search`, with the ID of the bank, so a search does not go on in another bank. The filters are in the URL (`filter.ts`). Logout deletes both (12.8). `actions/auth.ts` imports the cookie file itself and not the index: the logout button is on student pages, which must not reach the correct answers (§9).

### 3.4 Font

The font files of the project (IBM Plex Sans Arabic 1.1.0) have every character of 3.6: all tashkeel, U+0670, U+0671, U+06D6 to U+06ED, ﴿ ﴾ and ﷺ. A screenshot of 6 lines showed two faults: the verse number stands beside ۝ instead of inside, and the letters of ﷻ overlap. The rare marks U+08D3 to U+08E3 are missing.

**Second font: Scheherazade New 4.500** of SIL, OFL 1.1, released 2026-04. One file, `ScheherazadeNew-Regular.woff2` (122 KB), unchanged from the official release, with its `OFL.txt`, into `public/fonts/`. It has all these characters and draws ۝ and ﷻ correctly. Amiri and Noto Naskh Arabic place some marks far above the line.

`QuestionText` uses it for the whole question, its text and its options, when one of them contains a character of `/[\u06D6-\u06ED\u08A0-\u08FF\uFD3E\uFD3F\uFDFB]/`, or a hadith: a part between « » with tashkeel on at least 2 words (owner: verses and hadiths in this font). One question never mixes two fonts, so the component gets all texts of the question: `<QuestionText text={option} question={[text, ...options]} />`. Its letters are smaller than those of the normal font, so the CSS enlarges them to 118%. The browser loads the file only for a page with such a question, and it is not preloaded. The owner should see it once on a real page before the bank is finished.

## 4. Word files

### 4.1 Reading

`readDocx(file)` gives lines or one of the errors `notDocx`, `tooLarge`, `password`, `damaged`. It never throws. `parseQuestions(lines)` makes the questions of Requirement 5 from them, without knowing anything about Word.

A line has its text and what the parser must know: automatic Arabic letter or number, object (table, image, text box, equation), unreadable characters, underline or highlight, footnote or hidden text beside it. The reader follows styles and numbering definitions, because Word often keeps the letters أ ب ج د and the underline there.

| Situation | What happens |
|-----------|--------------|
| Tracked changes | Inserted text counts, deleted text and deleted paragraph marks do not (5.13) |
| Comments, headers, footers, page numbers | Other parts of the file. They are never opened |
| Characters that need a symbol font (private area, `w:sym`, Wingdings, QCF fonts) | Error of 5.11 |
| Hidden text | Not read. The question gets the note "يوجد نص قريب من السؤال لن يُستورد" |
| The dash that Word puts in place of a typed "-" | Counts as "-" |
| A fifth option (`هـ`) directly after four | Counts as an option, so 5.11 finds five. Otherwise it would silently become a part of the fourth |
| An object between two empty lines | Shown alone in its place, like 5.10 |
| Everything in a table or text box | Not read, only shown as an object. Without another question: "no question found" |
| A line that people mean as an answer or a difficulty, but that is not in 5.2, such as "الجواب: ب", "الصعوبة سهل" or "سهل" | Error "الإجابة غير موجودة" or the one of a wrong difficulty. Otherwise it would become a part of the next question |
| Old presentation letters, as copied from a PDF | Recognized as letters in the parts of 5.2. The text keeps them |
| An empty line with an automatic letter before other options | Counts as an empty option, because Word gives the next letter to the next line |
| A later line of the text begins with a typed or automatic number, or an option has more than one line | The note `extraLine`. Not split at the number, because a question can contain its own list "1. … 2. …" |
| A line through words, color behind words, small raised or lowered signs | The same note as for underlined words |
| Fractions and signs as a field (`EQ`, `SYMBOL`), a file inside the file | Errors of 5.11 |
| A page break inside a paragraph | A new line, but never an empty one |

### 4.2 Safety

| Danger | Answer |
|--------|--------|
| Wrong type, whatever the name | Decided by the content: the ZIP header, then the content type of the main part. .docm, .dotx, .xlsx and .doc are refused |
| ZIP bomb | The unpacked bytes are counted while reading, not taken from the file: at most 120 MB, 10,000 entries, 200 levels, 200,000 lines. A file of 1.9 MB that unpacks to 2,000 MB was refused after 0.4 s with 134 MB of memory |
| XML entities (XXE, "billion laughs") | Every DOCTYPE is refused. Word never writes one |
| Links to other files or addresses | Relationships are never read, so there is nothing to load (6.3) |
| Macros, embedded objects | Never opened |
| Two parts with the same name | Refused as damaged, because programs disagree about which one counts |
| A damaged part that can still be unpacked | The checksum of the ZIP file is compared, because `yauzl` does not do it. Otherwise one changed byte could change a text silently |
| Small file with very much work | Also limited: 6,000,000 tags, 50,000 styles or lists, 1,000,000 characters in one line. Above it: "too large" |
| Slow patterns | The patterns see only the first 300 characters of a line, and no pattern has two neighbours that match the same character. A line of 200,000 tatweels takes milliseconds |

The file is never written to the disk or the database.

### 4.3 Preview

`prepareImport` reads the file, compares it with the bank and saves one row in `import_previews`. The page shows 20 questions of it, and at most 100 rows with the texts between them.

- "In the bank" (5.11) also finds earlier versions. "Similar" (5.12) compares with what the bank has now, and with earlier questions of the file that have no error.
- Totals (6.5): "مكررة" are the questions with the errors "موجود في البنك", "موجود في البنك ومخفي" and "مكرر في الملف". "فيها أخطاء" are those with another error. "صالحة" have no error, "عليها ملاحظات" have a note; the same question can be in both.
- The page keeps only the numbers whose selection differs from 6.6. It stays mounted while admin turns pages.
- 6.10: the same `file_hash` in `question_imports` of this bank gives the date. When every question has the error "in the bank", the button is missing.
- Only the admin who uploaded the file can open its preview.
- A preview with more than 25,000,000 characters is refused as "too large". 5,000 questions of the full length have 20,000,000.

### 4.4 Import

`importQuestions` locks the bank, and only then reads the preview, because the same request could have been faster. It compares the exact keys again and writes everything in one transaction, with one `INSERT` for each table from one JSON text: a transaction may take only 10 seconds, also on a slow server. A question that entered the bank meanwhile is left out and counted (6.9). Then the preview is deleted. A second confirmation finds the finished import with this ID and gives the same answer, only without the number of skipped questions, which nothing stores.

When every selected question entered the bank meanwhile, the answer is "0 imported, n skipped", nothing is written and the preview stays (F7). Without a selected question the answer is `academics.staleData`: the page has no button then. The action does not refresh the page after an import, because the preview is gone and the page still has to show the numbers.

Old previews: `deleteOldPreviews` removes everything older than 23 hours, at each upload and once an hour in the timer of BL (`src/instrumentation-node.ts`).

### 4.5 Measurements

5,000 questions with tashkeel, split by Word into short runs: 0.3 MB, 31 MB of XML.

| Step | Time |
|------|------|
| Read the file | 1.0 to 1.3 s. 99% of the waits of other requests below 3 ms |
| Recognise the questions, calculate the keys | 0.2 s, in pieces |
| **Preview ready**, with all comparisons | **1.3 to 1.7 s** (allowed: 30 s) |
| Open a page of the preview | 35 ms |
| **Saved** | **1.5 to 2.6 s** (allowed: 30 s; the limit of a transaction is 10 s) |
| Longest moment in which the server answers nobody | 0.15 s |

A worker thread would save the 0.15 s and cost a second build entry. Not needed. `mammoth` needs 2.5 to 3.5 s for the same file.

## 5. Versions, options and corrections

**Versions.** `question_versions` and `answer_keys` are written together by `writeVersion()` and never change; the database refuses it. The bank shows the version of `questions.version`. The numbers of one question have no meaning beyond their order. A save without a difference creates nothing (15.3).

**Option keys.** After an edit, a text that moved to another place takes its key with it. A new text takes the key that its place had, or, if that one moved away, a free one:

```typescript
/** Random, so the key says nothing about the place or the correct answer (exam-taking 13.4) */
export function newKeys(): number[] {
  const keys = [1, 2, 3, 4]
  for (let i = 3; i > 0; i--) { const j = randomInt(i + 1); [keys[i], keys[j]] = [keys[j], keys[i]] }
  return keys
}

/**
 * 10.6: the keys of the options after an edit. A text that moved to another place takes its key with it.
 * A text that is new takes the key that its place had, or, if that key moved away, one that is free
 */
export function keepKeys(old: Pick<StoredContent, 'options' | 'optionKeys'>, options: string[]): number[] {
  const keys = options.map((o) => { const at = old.options.indexOf(o); return at < 0 ? 0 : old.optionKeys[at] })
  for (let i = 0; i < 4; i++) if (keys[i] === 0 && !keys.includes(old.optionKeys[i])) keys[i] = old.optionKeys[i]
  for (let i = 0; i < 4; i++) if (keys[i] === 0) keys[i] = [1, 2, 3, 4].find((k) => !keys.includes(k))!
  return keys
}
```

So admin can correct a spelling mistake in option ب, and everybody who chose it still has it chosen. When admin writes a completely different text into the field of option ب, the key stays too: the site cannot know the difference. The dialog of the correction therefore shows the old and the new option beside each other.

**What an edit changes**

| Where | Bank | This exam | Other exams |
|-------|------|-----------|-------------|
| Bank page (4.3) | New version | - | Stay. The page lists them (4.4) |
| Exam page before the first start (8.10) | New version | The same version | Stay |
| Exam page after the first start (10.4), checkbox off | - | New version with `only_for_exam_id` | Stay |
| The same, checkbox on | New version | The same version | Stay |
| "تحديث السؤال" (8.9) | - | The version of the bank | Stay |

If the bank already has exactly the corrected content, the exam gets that version, and nothing new is written. After the first start only when the options have the same keys too (F5): after some edits the same text can have another key in the bank, and the answers of the students would then point to other options. In that case the exam gets an own version.

**What the page showed.** `seenVersion` is the version in the exam, `bankVersion` the version of the bank that the user has seen, or null for "only in this exam". The page starts with `bankVersion` equal to `seenVersion`, because it shows the text of that version.

| Situation | Answer |
|-----------|--------|
| The exam has another version now | `changed`, with the question of the exam |
| The bank would change, and it has another version than `bankVersion` (F6, also after the first start) | `changedInBank`, with the question of the bank. The user compares and saves again with its version |
 The check for duplicates of 3.7 and 3.8 runs whenever the bank changes.

## 6. Concurrency

### 6.1 The locks

```typescript
// Lock order: subject (its bank), exam, everything else. All changes of staff go through these functions.
// lockBank and mayUseBank are in lib/question-bank/locks.ts, so lib/question-bank never imports lib/exams.
// The rest is in lib/exams/access.ts, readClock in lib/academics/change.ts, the queries in queries/exam-changes.ts

/** Waits for other changes of this bank and its exams, and reads the clock again after the wait */
export async function lockBank(c: Change, subjectId: string): Promise<boolean> {
  const rows = await c.tx.$queryRaw<unknown[]>`SELECT 1 FROM subjects WHERE id = ${subjectId}::uuid FOR NO KEY UPDATE`
  readClock(c)
  return rows.length === 1
}

/** Also writes down the release (exam-release.ts), so no change can forget it */
export async function lockExam(c: Change, examId: string) {
  await waitForKeys(c.tx, [`exam:${examId}`]) // The queue, see below
  await c.tx.$queryRaw`SELECT 1 FROM exams WHERE id = ${examId}::uuid FOR NO KEY UPDATE`
  readClock(c)
  await writeDownRelease(c.tx, examId, c.now)
  return c.tx.exam.findUniqueOrThrow({ where: { id: examId }, include: { offering: { include: { academicYear: true } } } })
}
export type LockedExam = Awaited<ReturnType<typeof lockExam>>

/** For the start of an exam (spec 7): starts do not wait for each other, only for changes, and changes for them */
export async function shareExam(c: Change, examId: string): Promise<void> {
  await shareKey(c.tx, `exam:${examId}`)
  await c.tx.$queryRaw`SELECT 1 FROM exams WHERE id = ${examId}::uuid FOR SHARE`
  readClock(c)
}

function readClock(c: Change) {
  c.now = c.clock()
  c.today = hebronDay(c.now)
}
```

| Who | Takes | Waits for |
|-----|-------|-----------|
| Every change by admin or a teacher | User row `FOR SHARE` (AS), subject `FOR NO KEY UPDATE`, exam `FOR NO KEY UPDATE` | Other changes in this bank and its exams |
| Request of a student (11.6) | Exam `FOR NO KEY UPDATE`. A request that is sent twice or too late is refused before the lock, so one student cannot stop the saves of all others again and again | Changes of this exam |
| Start, answer, submission (spec 7) | Exam `FOR SHARE` | Only a change of this exam, also one that is still waiting. Never another student |
| Pages | Nothing | Nobody |

- **Order:** always user, subject, exam, everything else. So there is no deadlock.
- **The queue of an exam:** PostgreSQL lets a new `FOR SHARE` pass a change that waits for the row. With 500 starts at once, a correction waited 5 seconds, until the last start. So both first take the advisory lock `exam:<id>` (starts, saves and submissions the shared one), which is first come, first served. The ID is in small letters in it, because a request can write it in capital ones. The row lock stays, for everything that does not know the queue.
- **After each wait the clock is read again.** The order of the changes and the order of their times are the same.
- **The lock `academic-structure`** is not used, with one exception: creating the midterm and the final happens inside the operation of AS that creates the offering, which holds it already. Ending an enrollment or an assignment at the same moment as a change here has no bad result: the teacher's right is read inside the transaction, and the next request is refused (14.4).
- Prisma waits at most 5 seconds for a lock; then the user sees `auth.busy`.

### 6.2 What happens at the same moment

| Situation | Result |
|-----------|--------|
| First start against a change of the content (10.2) | One waits for the other. Either every student has the new content, or the change sees the start and needs W28. 40 rounds with 5 starts each, both orders happened, never a mixture |
| 500 starts at once, with a correction in between | Nobody is refused, and the correction is saved long before the last start (0.6 s of 3.2 s on a busy computer, with the real start) |
| A start while another start is not finished | Does not wait |
| Equal or similar questions sent by several people | One is saved; the others see it (3.7, 3.8). 30 rounds with 4 requests |
| Two editors of one question | The second gets the message of AS 20.10 with the saved version and keeps the own text (4.8) |
| Two people add or remove different questions | Both stay (8.12). Adding one that is already there changes nothing |
| Two people change the same points, place or setting | The second gets `academics.staleData`. Different settings are both saved |
| More than 200 questions by two requests | The second is refused |
| 1,200 mixed changes, starts, saves, requests and practice exams by 30 people | No deadlock, nobody gets `auth.busy`, no published exam without a question |
| Cancelling and publishing | The exam is always cancelled |
| New questions before the exam and a start | The student answered the old ones, which stay, or gets `academics.staleData` |
| The exam is released while a change of it is running | `lockExam` remembers the moment of the release, and `runChange` reads the clock again at the end of the work. When the moment has come, everything is undone and the work runs again: now it is a change after the release, with W30, or the request is too late. Only the commit itself, some milliseconds, is left: a student who loaded the page in this moment may have seen the result once |

### 6.3 The same request twice, and old pages

- New questions, exams and imports get their ID from the form. A second request finds it and answers "saved". For a question, only when text, options in their order, correct answer and difficulty are those of version 1. Otherwise the person corrected the form after a lost answer, and "saved" would be wrong: `academics.staleData`.
- An edit sends `seenVersion`. If the content is already as wanted, the answer is "saved", also after a lost answer.
- Settings and points send what the page showed (`seen`) and what the user wants. Only fields that the user changed are saved.
- "Move" sends the neighbour that the page showed. The list of Requirement 16 sends the IDs it showed.

## 7. Release and practice

### 7.1 The one definition

```typescript
type Tx = Prisma.TransactionClient

// The one definition of "released" (12.1, 12.2). `e` is always the row of the exam.

/** How long an official exam waits for makeup requests after its end. A demo exam does not wait */
const requestTime = Prisma.sql`CASE e.type WHEN 'DEMO' THEN interval '0' ELSE interval '24 hours' END`

/** Everything that 12.1 asks for is true at `now` */
const conditions = (now: Date) => Prisma.sql`(
  e.published_at IS NOT NULL AND e.cancelled_at IS NULL AND e.ends_at + ${requestTime} <= ${now}::timestamptz
  AND NOT EXISTS (SELECT 1 FROM exam_makeups m WHERE m.exam_id = e.id AND m.withdrawn_at IS NULL AND m.ends_at > ${now}::timestamptz)
  AND NOT EXISTS (SELECT 1 FROM makeup_requests r WHERE r.exam_id = e.id AND r.decision IS NULL))`

/** The latest moment that 12.1 waits for, as far as the exam and its makeup exams say now. It can be in the future */
const moment = Prisma.sql`GREATEST(e.published_at, e.ends_at + ${requestTime},
  (SELECT max(LEAST(m.ends_at, m.withdrawn_at)) FROM exam_makeups m WHERE m.exam_id = e.id), -- LEAST skips an empty value
  (SELECT max(r.decided_at) FROM makeup_requests r WHERE r.exam_id = e.id))`

/** 12.1: once released, an exam stays released, except while it is cancelled or a draft */
export const isReleased = (now: Date) => Prisma.sql`(
  e.published_at IS NOT NULL AND e.cancelled_at IS NULL AND (e.released_at IS NOT NULL OR ${conditions(now)}))`

/** 12.3: this student also has no own makeup exam that has not ended. For every student it is the same rule, whenever the makeup was given */
export const isVisibleTo = (studentId: string, now: Date) => Prisma.sql`(${isReleased(now)}
  AND NOT EXISTS (SELECT 1 FROM exam_makeups m WHERE m.exam_id = e.id AND m.student_id = ${studentId}::uuid
    AND m.withdrawn_at IS NULL AND m.ends_at > ${now}::timestamptz))`

/**
 * Must run before every change of an exam, its dates, makeup exams or requests, with the row locked.
 * If the exam is released at this moment, it writes this down, and no later change can take it back.
 */
export async function writeDownRelease(tx: Tx, examId: string, now: Date): Promise<void> {
  await tx.$executeRaw`UPDATE exams e SET released_at = ${moment}, updated_at = now()
    WHERE e.id = ${examId}::uuid AND e.released_at IS NULL AND ${conditions(now)}`
}

/** 9.9 in SQL, for the filters of the lists. examState() in lib/exams/rules.ts gives the same answer for one exam */
export const stateOf = (now: Date) => Prisma.sql`(CASE
  WHEN e.cancelled_at IS NOT NULL THEN 'CANCELLED' WHEN e.published_at IS NULL THEN 'DRAFT' WHEN ${isReleased(now)} THEN 'RELEASED'
  WHEN e.starts_at > ${now}::timestamptz THEN 'PUBLISHED' WHEN e.ends_at > ${now}::timestamptz THEN 'RUNNING' ELSE 'ENDED' END)`

export type Release = {
  examId: string; released: boolean
  /** When it was released, or, if nothing changes, when it will be. Null: a draft */
  at: Date | null
  /** Requests without a decision. While there are some, `at` can become later (12.4) */
  undecided: number
}

export async function examReleases(tx: Tx, examIds: string[], now: Date): Promise<Map<string, Release>> {
  const rows = await tx.$queryRaw<Release[]>`
    SELECT e.id AS "examId", ${isReleased(now)} AS released,
      CASE WHEN e.published_at IS NOT NULL THEN COALESCE(e.released_at, ${moment}) END AS at,
      (SELECT count(*)::int FROM makeup_requests r WHERE r.exam_id = e.id AND r.decision IS NULL) AS undecided
    FROM exams e WHERE e.id = ANY(${examIds}::uuid[])`
  return new Map(rows.map((r) => [r.examId, r]))
}

/** For specs 7 and 9: may this student see results and correct answers of this exam now? */
export async function resultsVisible(tx: Tx, examId: string, studentId: string, now: Date): Promise<boolean> {
  const rows = await tx.$queryRaw<{ ok: boolean }[]>`
    SELECT ${isVisibleTo(studentId, now)} AS ok FROM exams e WHERE e.id = ${examId}::uuid`
  return rows[0]?.ok ?? false
}
```

`lockExam()` calls `writeDownRelease()` before anything else can happen. So the memory of 12.1 is written at the last moment at which it could get lost, and only there. Opening a page writes nothing (15.4).

| Case | Result |
|------|--------|
| Nothing changes after the end | Released by the clock alone. `released_at` stays empty for ever |
| A makeup exam or a later end after the release | The lock writes the release first. Results stay visible; only the student with the makeup exam waits (12.3) |
| Cancelled after the release, somebody had started | Hidden while cancelled. Restored: visible at once, with the old moment |
| Cancelled before the release, restored later | Released at the moment of the restore, if the time is over |
| Cancelled after the release and restored as a draft (nobody started) | The same as the next row (F3) |
| Returned to a draft after the release (nobody started) | Hidden as a draft, and `released_at` is emptied. Published again: released only when the conditions are true again (P1 in §18) |
| Undecided request | Waits (12.1). A request that comes after the release, because admin set a later end, changes nothing |

`stateOf()` gives the states of 9.9 for filters in lists, `examState()` for one exam. A test compares both.

**Tested** with 60 random stories of 8 days each (dates, makeup exams, requests, cancelling, restoring, drafts) against a simulation that goes through the time in steps: 3,840 checks, equal. In 1,139 of them only the written moment kept the exam released. Speed: 20 exams 1 ms; 2,000 exams with 4,000 makeup exams 14 ms.

### 7.2 Questions for practice

```typescript
/** `count` random questions of the subject that are not hidden (12.6), each with the same chance (practice-exams 1.5) */
export const pickForPractice = (tx: Prisma.TransactionClient, subjectId: string, count: number) =>
  tx.$queryRaw<{ id: string; version: number }[]>`
    SELECT id, version FROM questions WHERE subject_id = ${subjectId}::uuid AND hidden_at IS NULL
    ORDER BY random() LIMIT ${count}`
```

The project owner decided on 2026-12-27 that practice exams may contain questions of exams. So nothing is compared with the exams, and creating a practice exam locks nothing here.

## 8. Operations

### 8.1 Signatures

`tests/signatures.ts` checks these types against the code.

```typescript
type Confirmed = { confirmed: string[] } // Fingerprints of the warnings that admin saw
type Op<I, T = null> = (ctx: ChangeContext, input: I) => Promise<Outcome<T>>
/** Can also answer with the question that stops the save: duplicate (3.7), similar (3.8), changed (4.8), changedInBank (§5) */
type Save<I, T> = (ctx: ChangeContext, input: I) => Promise<SaveOutcome<T>>
type Period = { startsAt: Date; endsAt: Date }
type Refused = { studentId: string; name: string; error: MessageKey }
type Edit = { seenVersion: number; content: ContentInput; addAnyway: boolean }

type Bank = {
  createQuestion: Save<{ id: string; subjectId: string; content: ContentInput; addAnyway: boolean }, { id: string }>
  editQuestion: Save<{ id: string } & Edit, { version: number }>
  setHidden: Op<{ id: string; hidden: boolean }>
}
type Import = {
  prepareImport: (admin: { id: string }, input: { subjectId: string; fileName: string; file: Buffer }, now: Date) => Promise<Outcome<{ previewId: string }>>
  importQuestions: Op<{ previewId: string; changed: number[] }, { imported: number; skipped: number }> // changed: other than selected at first
  hideImport: Op<{ importId: string }, { hidden: number }>
}
type Exams = {
  createExam: Op<{ id: string; offeringId: string; name: string; type: 'ADDITIONAL' | 'DEMO'; percentage: string | null }, { id: string }>
  updateExam: Op<{ examId: string; seen: Settings; wanted: Settings } & Confirmed> // W27 W28 W29 W30 W35
  addQuestions: Op<{ examId: string; questionIds: string[] } & Confirmed, { added: number }> // W28 W35, also below
  copyQuestions: Op<{ examId: string; fromExamId: string } & Confirmed, { added: number }>
  addNewQuestion: Save<{ examId: string; id: string; content: ContentInput; addAnyway: boolean } & Confirmed, { added: number }>
  removeQuestion: Op<{ examId: string; examQuestionId: string; take: boolean } & Confirmed> // take: false is "تراجع"
  moveQuestion: Op<{ examId: string; examQuestionId: string; neighbourId: string; up: boolean } & Confirmed>
  setPoints: Op<{ examId: string; seen: Record<string, string>; points: string } & Confirmed>
  correctQuestion: Save<{ examId: string; examQuestionId: string; bankVersion: number | null } & Edit & Confirmed, { version: number }> // null: only in this exam
  refreshQuestion: Op<{ examId: string; examQuestionId: string; seenVersion: number } & Confirmed> // F4
  publishExam: Op<{ examId: string }>
  unpublishExam: Op<{ examId: string }>
  cancelExam: Op<{ examId: string } & Confirmed> // W31
  restoreExam: Op<{ examId: string }>
}
type Makeups = {
  giveMakeups: Op<{ examId: string; studentIds: string[] } & Period & Confirmed, { given: string[]; refused: Refused[] }> // W30 W32 W33 W34 W9
  changeMakeup: Op<{ makeupId: string; seen: Period } & Period & Confirmed> // W29 W30 W32
  withdrawMakeup: Op<{ makeupId: string } & Confirmed> // W36
  requestMakeup: Op<{ examId: string; reason: string }> // The only operation of a student
  rejectRequest: Op<{ requestId: string; note: string }>
}
type Intro = { saveIntro: Op<{ examId: string; seen: string[]; questions: IntroInput[] }, { ids: string[] }> }
```

`Settings` are start, end, duration, both shuffling settings and the name.

### 8.2 The common beginning

`openExam()` of `access.ts` starts every operation on an exam: rights, locks, state, attempts. It answers

1. a teacher without an open assignment to the offering, and a wrong ID for a teacher: `auth.actionForbidden` (14.2, 14.3);
2. a wrong ID for admin, and a cancelled exam: `academics.staleData` (10.9). Only `restoreExam` asks for a cancelled one;
3. otherwise the exam, the attempts (10.12), and whether it is released.

Then come the checks of the values, then the warnings, then the change and its audit entry. `stopFor()` gives a teacher the warnings with `adminOnly`, whatever the request contains as confirmation (1.3).

### 8.3 Bank

| Operation | Steps |
|-----------|-------|
| `createQuestion` | Rights of 2.3, checks of 3.3 in the order of the table, lock, 3.7, 3.8 unless `addAnyway` |
| `editQuestion` | The same. 3.8 only when the text changed, so an old similar pair does not stop every edit. Answer of 4.4: the page loads the exams with another version that the user may open |
| `setHidden` | Admin every question, a teacher only own ones (4.5) |
| `hideImport` | All questions of the import that are not hidden, one entry with their number |

### 8.4 Exams

- **`createOfficialExams(c, offeringId)`** creates midterm and final with 40% and two audit entries (7.1). It is in `lib/academics/official-exams.ts`, so `lib/academics` never imports `lib/exams`. The one function of AS that inserts offerings, `insertOfferings()` in `structure.ts`, calls it, for `createClass` and `addClassSubject`. A scan test refuses `offering.create` anywhere else. The migration does the same for existing offerings, with `automatic: true`.
- **`createExam`**: name (7.5), percentage as text with at most 2 decimals. A teacher can only create a demo exam (7.3).
- **`updateExam`**: `mergeSettings` finds the changed fields. A teacher may not change start or end of an exam with a percentage (9.2). Then the checks of 9.3; "the end has passed" only for a new end. A published exam must stay complete (9.6). After the first start, a start in the future is refused (10.7). Changing the shuffling is a change of the content.
- **`publishExam`**: 9.6 with the list of what is missing. An exam whose end has passed is refused with "موعد نهاية الامتحان مضى" (P2 in §18).
- **`unpublishExam`**: until the first start (9.8).
- **`cancelExam`**, **`restoreExam`**: 10.8 to 10.10. Restoring checks the name again. A restore that gives a draft empties `released_at`, like `unpublishExam`.

### 8.5 Questions of an exam

- `addQuestions` takes IDs, also for the random selection: `randomQuestions()` only reads and shows them first (8.2). A question that is hidden meanwhile gives `academics.staleData` and adds nothing. Questions already in the exam are skipped.
- `randomQuestions` leaves out hidden questions, those of this exam, and by default those of other exams of the offering that are not cancelled (8.3). If one difficulty has too few, it returns what is available (8.4). The picked questions come in a random order, not one difficulty after the other: the exam keeps this order, and students must not see the difficulty in it (12.5).
- `copyQuestions` takes points and order from the other exam, but the version of the bank, as 8.9 asks for every added question.
- `moveQuestion` gets the direction too. Without it, the same request sent twice would move the question back (15.5).
- `addQuestions` leaves out a question that was removed after the first start: it comes back only with "تراجع", with the answers of the students.
- `removeQuestion`: `DROPPED` before the first start, `REMOVED` afterwards. The last question of a published exam cannot be removed (9.6).
- After the first start every one of these operations writes `exam_corrected` and sets `corrected_at` (15.1).

### 8.6 Makeup exams

- `giveMakeups` checks each student: `offeringAccess()` of AS gives `NONE` for "never" and for "only by mistake" (11.2). Refused students are listed; the others go on after the confirmation. With no student left, the answer is the first error, with all of them in `refused` (LA).
- The request of the student, if there is one, is accepted and gets the new makeup exam: an undecided one, a rejected one, because admin changed the decision (11.10), and one that was accepted with an older makeup exam. Otherwise the student would see the old dates, or "سُحب الامتحان التعويضي", beside a new makeup exam (11.8).
- `changeMakeup` cannot reopen an old makeup exam while the student has a newer one that has not ended (11.5).
- `requestMakeup`: the only operation of a student, in its own file, and `ownRequest()` is the query for 11.8. The page of the student imports both directly, not `lib/exams`. An exam that is not the student's own, a draft, a cancelled exam and a wrong ID get the same answer. The time of 11.6 is `requestDeadline()`; at this moment the exam can be released, so there is no gap and no overlap.
- W32: the end is after midnight at the beginning of the next semester. No next academic year in the site: no warning (11.4).

### 8.7 Warnings

W27 to W36 join `WarningParams` of AS §5.3. W27 and W32 have a date, the others nothing. W27 lists each day outside the semester once.

| Warning | Where |
|---------|-------|
| W27 | `updateExam`, for a new start or end |
| W28, W35 | Every change of the content, also shuffling: after the first start, after the release |
| W29 | `updateExam` for dates and duration, `changeMakeup` |
| W30 | `updateExam` for dates, `giveMakeups`, `changeMakeup`: after the release |
| W31 | `cancelExam` |
| W32, W33, W34, W9 | `giveMakeups`; W32 also `changeMakeup`. W33, W34 and W9 under the name of the student |
| W36 | `withdrawMakeup` |

`grades` adds W49 to W52 directly before `stopFor()` in the operations of §8.5, `cancelExam`, `restoreExam` and `createExam` (10.5).

## 9. Secrecy

| Layer | What it does |
|-------|--------------|
| Table | Correct answer and difficulty are only in `answer_keys` (D5) |
| Type | `StudentQuestion` has no field for them. The student components accept only this type |
| Files | Only `question-bank.ts`, `question-versions.ts`, `question-imports.ts` and `exam-pages.ts` read `answer_keys` or the items of a preview. A test searches `src/` and compares with this list, and follows all imports from the student pages and student queries: none may reach one of these files |
| Behaviour | The test below |

```typescript
// What a student may see of the questions. The preview (9.10) and the exam screen of spec 7 both use it.
// This file must never read the table of the correct answers: tests/unit/answer-secrecy.test.ts checks this

export type StudentOption = { key: number; text: string }
export type StudentQuestion = { id: string; text: string; points: string; options: StudentOption[] }

export async function studentQuestions(tx: Prisma.TransactionClient, examId: string): Promise<StudentQuestion[]> {
  const rows = await tx.examQuestion.findMany({
    where: { examId, state: 'IN' }, orderBy: [{ position: 'asc' }, { id: 'asc' }],
    select: { id: true, points: true, questionVersion: { select: { text: true, options: true, optionKeys: true } } },
  })
  return rows.map(({ id, points, questionVersion: v }) =>
    ({ id, points: points.toString(), text: v.text, options: v.options.map((text, i) => ({ key: v.optionKeys[i], text })) }))
}
```

**The test that finds a mistake by itself.** It asks for a response of a student, changes only the correct answers and difficulties in the database, and asks again. The two responses must be equal, byte for byte. So it does not matter under which name, in which order or in which address an answer escapes. A trial version ran it for the preview, the release check, the practice check, a refused action and a request. Then five mistakes were built in on purpose: the query of the teachers, a harmless field name, only the order of the options, only an address, only "right or wrong". It found all five.

The comparison is in `tests/integration/exams/secrets.ts`: `hidesAnswers()` for every response before the results, and `hidesQuestions()`, which changes the texts, options and points, also for every response before the start. The list of files is in `tests/unit/answer-secrecy.test.ts`. A page of a student imports `lib/exams/rules.ts` and not `lib/exams`, as soon as `index.ts` exports operations that read `answer_keys`.

Spec 7 adds each of its pages, actions and routes to the list of this test, and a second change for ET 13.4: the original order of questions and options. Rules for the student side:

- An exam question is sent with its own ID, not the ID of the bank, and never with version, position, `added_at` or state.
- No question before the start: the exam list and the page before the start use no query on questions, only a number.
- Error messages are keys without values. `cannotPublish` and the warnings go only to staff.
- `logUnexpectedError()` of FA writes no parameters of a query. Audit entries have IDs and versions, and a test searches the audit log for every question text (12.7).

**After a logout** (12.8): all pages have `no-store` from `src/proxy.ts`, and the logout replaces the page (FA). `LogoutButton` tells the other tabs. `SessionWatch` in the navigation then sends every private page to the login, and covers a page that the back button brings back until the server has answered (FA, Logout Flow). The exam screen has its own rule. The end-to-end test of FA for the back button gets one bank page and one exam page.

## 10. Questions before the exam

`saveIntro` saves the whole list in its order. It is one form, so adding, editing, moving, removing and copying are one save.

1. Only admin (16.1). Lock, not cancelled, at most 10 questions, checks of 16.4 with the number of the question as the field.
2. The IDs that the page showed must be the IDs of now, else AS 20.10.
3. Unchanged questions keep their row, only the position changes. Each edit is a new row with the same `series_id`.
4. An old row is deleted, or gets `retired_at` when `answeredIntro()` says that a student answered it. The foreign key of spec 7 is `Restrict`, so the database refuses the deletion too (16.7).

- The student sends the IDs of the rows with the answers. If admin changed the list meanwhile, the IDs do not fit, and ET 18.5 applies without a version number.
- "نسخ من امتحان آخر" (16.5) only fills the form with the questions of the other exam and `id: null`. Nothing is saved before admin saves.
- They cannot be mixed up with exam questions: another table, other names (`IntroInput`, `ExamIntroQuestion`), no relation to the bank, and no function of `lib/exams/questions.ts` accepts them (16.6). No warning W28 (16.7). `missingFor` does not know them.
- Boxes are identified by their place in the row, because a row never changes.

## 11. Pages and actions

### 11.1 Admin

| Page | Content |
|------|---------|
| `/admin/question-bank` | All subjects, also stopped ones, with the number of visible questions per difficulty (2.2) |
| `/admin/question-bank/[subjectId]` | Search, filters, questions in pages of 20, "إضافة سؤال", "استيراد من Word", link to the imports |
| `…/questions/[id]` | The question, the form, hide or show, all versions with person and time, "نسخة لامتحان واحد، ولم يتغير بها السؤال في البنك" beside those with `only_for_exam_id`, and the exams with this question |
| `…/import`, `…/import/[previewId]`, `…/imports` | Format example and upload, whose button "معاينة الأسئلة" opens the preview; preview; list of imports with "إخفاء أسئلة هذا الاستيراد", in pages of 20 (6.13, 13.6) |
| `/admin/exams` | Filters of 13.1, cards of 13.4, "تحتاج إلى متابعة" (13.2) |
| `/admin/exams/[id]` | Settings, questions with points and total, questions before the exam, makeup exams and requests, release (12.4), all actions |
| `/admin/exams/[id]/questions/add` | Selection from the bank, random selection, copy from another exam |
| `/admin/exams/[id]/preview` | 9.10: the questions of Requirement 16 first, then `studentQuestions()` with the components of the student. It says when an order will be shuffled |
| `/admin/makeup-requests` | 11.9 |

The current semester of 13.1 is the one that contains today, or the next one, or the last one. It applies when the address has neither a year nor a semester. Without them, "تحتاج إلى متابعة" is about all semesters, so its list has as many exams as the number on the dashboard says. A draft leaves the list when every student of its offering has a released grade: a midterm or final on paper stays a draft, and admin must not cancel it, because this takes its percentage out of the grade (GR 2.10). An offering without students stays in the list, and so does one where a release was ended again. Only the list changes, not the draft. Dashboard: links with the number of 13.2 and of undecided requests. The page of an offering (AS 18.4) gets the list of its exams with "إضافة امتحان" and "إضافة امتحان تجريبي".

### 11.2 Teacher

The same components below `/teacher/question-bank` (only banks of 2.3) and `/teacher/exams` (13.3), without import, versions, cancelling an exam with a percentage, and makeup actions. The exam page shows start and end as text for exams with a percentage, the questions of Requirement 16 as text, and of makeup exams only name, class and dates (11.11). The page of the offering (AS 19.3) shows its exams. After the first start the buttons for the content are missing and "بدأ طلاب هذا الامتحان" stands there; a request from an old page gets the text of 1.3.

**The queries** of both areas are in `exam-pages.ts`. Each takes the `Viewer` from the session and has the rights in its SQL.

- `findExams`, `findExamPage` and `copySources` give admin and teachers the same fields. For a teacher `requests` is empty, `makeups[].admin` is null, and removed questions and withdrawn makeup exams are left out.
- `makeupStudents`, `makeupRequests` and `countRequests` give a teacher nothing.
- `teacherWork` is what waits for a teacher on the dashboard (FA 20.9): the drafts of 13.2 that have a start, and the offerings with missing activities grades.
- The class of a student is the class of the enrollment now, or the last one, with the same times as `offeringAccess()` (7.7).
- The requests of a cancelled exam are not in the list and not in the number (10.9). The page of that exam still shows them.

### 11.3 Student

This spec has no student page. It gives spec 7 the component `MakeupRequest` with the button, the reason, the state and the note (11.6 to 11.8), and its query, which filters by the user of the session. A makeup exam that was withdrawn after the acceptance shows "سُحب الامتحان التعويضي".

### 11.4 Actions and the route

One thin Server Action per operation of §8.1, in the form of AS §10.3: `authorizeChange([...])`, Zod with `strictObject`, one operation, `refresh()`. Limits in Zod: texts 10,000 characters (the operation gives the message of 3.3), 200 question IDs, 100 students, 5,000 numbers in `changed`. Decimals travel as text.

`POST /api/subjects/[id]/question-imports` takes the file as the body, because a Server Action accepts only 1 MB:

1. Another or no origin, then every role except admin: 403, before anything is read.
2. The ID, the content type `application/octet-stream` (another site cannot send it without asking first) and the subject: `academics.staleData`, also without reading the body.
3. `Content-Length` above 10 MB: refused at once. Otherwise the route counts the bytes itself and stops at the limit, because a stream has no known size.
4. `deleteOldPreviews`, then `prepareImport`. The name of the file comes from the header `x-file-name`, encoded with `encodeURIComponent`: only the last part, without control and direction signs, at most 200 characters, and only for showing.
5. An unexpected error gives status 500 without content (`answerTo`), so the page shows the text for a lost connection.

- `hasOwnOrigin`, `answer`, `answerTo` and `forbidden` are those of LA §7.3, `authorizeChange` is from AS.
- The hourly timer `startCleanup()` in `src/instrumentation-node.ts` has a list of jobs. Each one fails alone and is only logged. BL adds its cleanup of uploads to this list.
- The upload in parts of BL is not used: the file has at most 10 MB and is never stored.
- The page opens the preview with the ID of the answer. Without an answer it shows "تعذّر الحفظ. تحقق من الاتصال وحاول مرة أخرى"; the lost preview is deleted later. (Since 2026-12-28:) the page ends the request itself after 60 seconds plus the time that the file needs at 80 kbit/s (`ImportUpload`), because a dead connection can swallow it without an error.

**Next.js cuts the body.** With `proxy.ts`, a route gets only the first 10 MB of a larger body, without an error, and `Content-Length` is changed too. An 11 MB file would be called damaged. `experimental.proxyClientMaxBodySize: '11mb'` in `next.config.ts` solves it: tested with 10 MB (accepted), 10 MB and 1 byte, 11 MB and 30 MB (all "too large"). The browser checks the size before sending as well.

### 11.5 Components and phone layout

| Component | Purpose |
|-----------|---------|
| `QuestionText` | The only place that shows a text of a question or an option: `pre-wrap`, `dir="auto"`, the second font (§3.4). `dir="auto"` is on an inner element, so a number or a Latin option still starts on the right |
| `QuestionForm` | Five text areas, radio buttons, difficulty. Bank, exam and correction. Shows the twin of 3.7 or 3.8, or the saved version of 4.8, above the entered values |
| `QuestionPicker` | The bank with checkboxes. Stays mounted while the user searches and turns pages, as in AS §10.5, so the selection stays (8.1) |
| `ExamQuestions` | Order with "up" and "down" buttons, no dragging. Points, remove, correct |
| `useChange` (AS) | Gets the third result of `SaveOutcome`, `adminOnly`, and "تعذّر الحفظ. تحقق من الاتصال وحاول مرة أخرى" when the request fails, with all values kept (3.9) |

- **The table of exams (13.9).** `ExamList` writes the cards and `ExamTable` from the same rows, and CSS shows one: the table from 64rem. The cards on the page of an offering stay cards there, because they have one subject. Duration and number of questions stand below the type, the semester below the subject. The query does not change.
- All as cards at 360 px. The correct option has the words "الإجابة الصحيحة", never only a color (13.8). State and difficulty are `StatusBadge` with text.
- Date and time are two fields, as in LA. Both empty: no date yet. Only one of them: "التاريخ ووقت البداية ووقت النهاية مطلوبة" (LA 2.3). The action changes them into a moment with `hebronMoment(day, time)`, and pages show the moment as Hebron time again, so the shown time stays the same after a clock change (9.1). In the night of the clock change, an hour that comes twice means the first one, and a skipped time becomes one hour later; the confirmation of 9.5 shows it. Tested for every day of 5 years and every minute around both changes of 2026.
- Links in the bottom navigation: teacher "الامتحانات"; everything else on the dashboard.

## 12. Permissions

A = allowed, F = forbidden (page `/403`, or the text of AS 20.2), W = the texts of 1.3 after the first start, L = `/login`, N = "الصفحة غير موجودة".

| Page or action | Admin | Teacher of the offering or subject | Other teacher | Student | Visitor, deactivated |
|---|:-:|:-:|:-:|:-:|:-:|
| Pages below `/admin` of this spec | A | F | F | F | L |
| `/teacher/question-bank/[subjectId]` | F | A, any open assignment in the subject | F | F | L |
| `/teacher/exams`, `/teacher/exams/[id]` and below | F | A, also of past semesters | F | F | L |
| `createQuestion`, `editQuestion` | A | A | F | F | L |
| `setHidden` | A | A for own questions, else F | F | F | L |
| Upload route, `importQuestions`, `hideImport` | A | F | F | F | L |
| `createExam` with a percentage | A | F | F | F | L |
| `createExam` demo | A | A | F | F | L |
| `updateExam`: start, end | A | Demo exam A/W, else F | F | F | L |
| `updateExam`: the rest; all operations on questions; `publishExam`, `unpublishExam` | A | A/W | F | F | L |
| `cancelExam` | A | Demo exam A/W, else F | F | F | L |
| `restoreExam`, `saveIntro` | A | F | F | F | L |
| `giveMakeups`, `changeMakeup`, `withdrawMakeup`, `rejectRequest` | A | F | F | F | L |
| `requestMakeup` | F | F | F | A, own exam | L |
| Wrong ID | N, action `staleData` | F | F | F | L |

Queries for teachers have the right inside the query, as in AS §11. This also counts for the exam that is being filled: `bankPage` marks "موجود في الامتحان" only when the viewer may open this exam, because otherwise the ID of a draft in the address would tell its questions. `randomQuestions` takes only the ID of the exam and finds subject and offering itself. What each role gets:

| View | Not included |
|------|--------------|
| Bank, teacher | Versions, who added a question (only "mine"). For exams of others only `usedElsewhere`, and only after the release (2.7) |
| Exam, teacher | Reasons and notes of requests, corrections of admin, answers to Requirement 16 |
| Request, student | Everything except the own state, dates, reason and note |

## 13. Messages

The keys join `ar.ts` like those of AS. A script found every quoted text of the requirements here or in AS.

```typescript
export const examsMessages = {
  warning: {
    adminOnly: 'هذا الإجراء للإدارة فقط',
    W27: 'موعد الامتحان خارج تواريخ الفصل الدراسي: {date}.',
    W28: 'بدأ طلاب هذا الامتحان، وسيشملهم هذا التغيير. من أرسل إجاباته لن يستطيع الإجابة مرة أخرى.',
    W29: 'بدأ طلاب هذا الامتحان، وقد يتغير الوقت المتاح لهم.',
    W30: 'ظهرت نتائج هذا الامتحان وإجاباته للطلاب، ولن تُخفى مرة أخرى. قد يعرف الطالب الإجابات.',
    W31: 'بدأ طلاب هذا الامتحان. بعد إلغائه لن يُحتسب ولن تظهر نتيجته لهم.',
    W32: 'لا ينتهي الامتحان التعويضي قبل بداية الفصل التالي: {date}.',
    W33: 'بدأ الطالب هذا الامتحان من قبل. إذا بدأ الامتحان التعويضي فستُحتسب محاولته الجديدة فقط.',
    W34: 'لم يعد الطالب مسجلًا في هذا المقرر.',
    W35: 'ظهرت نتائج هذا الامتحان للطلاب، وقد تتغير علاماتهم.',
    W36: 'بدأ الطالب الامتحان التعويضي. بعد سحبه لن تُحتسب محاولته فيه.',
  },
  questionBank: {
    title: 'بنك الأسئلة',
    textRequired: 'نص السؤال مطلوب',
    optionsRequired: 'الخيارات الأربعة مطلوبة',
    correctRequired: 'اختر الإجابة الصحيحة',
    equalOptions: 'يوجد خياران متطابقان',
    tooLong: 'النص أطول من الحد المسموح',
    duplicate: 'هذا السؤال موجود في البنك',
    similar: 'يوجد سؤال مشابه في البنك',
    connectionLost: 'تعذّر الحفظ. تحقق من الاتصال وحاول مرة أخرى',
    unchangedInExams: 'لم يتغير السؤال في هذه الامتحانات',
    empty: 'لا توجد أسئلة في هذا البنك',
    nothingFound: 'لا توجد نتائج',
    hidden: 'مخفي', hiddenInBank: 'مخفي في البنك', used: 'سبق استخدامه', mine: 'أسئلة أضفتها',
    difficulty: { EASY: 'سهل', MEDIUM: 'متوسط', HARD: 'صعب' },
    action: { add: 'إضافة سؤال', addAnyway: 'إضافة السؤال', hide: 'إخفاء السؤال', show: 'إظهار السؤال' },
  },
  questionImport: {
    action: { open: 'استيراد من Word', confirm: 'استيراد الأسئلة المختارة', hide: 'إخفاء أسئلة هذا الاستيراد' },
    notDocx: 'الملف ليس بصيغة Word (.docx)',
    tooLarge: 'حجم الملف أكبر من الحد المسموح (10 ميغابايت)',
    password: 'الملف محمي بكلمة مرور. أزل الحماية ثم ارفعه مرة أخرى',
    damaged: 'الملف تالف أو غير مكتمل. جرّب نسخة أخرى',
    noQuestions: 'لم نجد أسئلة في هذا الملف. تحقق من تنسيق الأسئلة',
    tooMany: 'الحد الأقصى 5000 سؤال في الملف الواحد',
    otherText: 'نص لا يتبع أي سؤال',
    problem: {
      noText: 'نص السؤال غير موجود',
      notFourOptions: 'يجب أن يكون للسؤال 4 خيارات: أ، ب، ج، د',
      letterTwice: 'الحرف {letter} مكرر',
      optionEmpty: 'الخيار {letter} فارغ',
      equalOptions: 'يوجد خياران متطابقان',
      noAnswer: 'الإجابة غير موجودة',
      answerNotOneLetter: 'الإجابة يجب أن تكون حرفًا واحدًا: أ أو ب أو ج أو د',
      severalAnswers: 'للسؤال أكثر من سطر إجابة',
      badDifficulty: 'الصعوبة يجب أن تكون: سهل أو متوسط أو صعب',
      tooLong: 'النص أطول من الحد المسموح',
      object: 'يوجد جدول أو صورة أو معادلة، ولا يمكن استيرادها',
      unreadable: 'توجد رموز لا يمكن قراءتها خارج Word',
      inBank: 'موجود في البنك', inBankHidden: 'موجود في البنك ومخفي', inFile: 'مكرر في الملف',
    },
    note: {
      similar: 'يشبه سؤالًا آخر', marked: 'لن يظهر الخط تحت الكلمات أو لونها',
      sideText: 'يوجد نص قريب من السؤال لن يُستورد',
      extraLine: 'راجع النص: قد يكون فيه سطر ليس من السؤال',
    },
    totals: 'صالحة: {valid}، فيها أخطاء: {errors}، مكررة: {duplicates}، عليها ملاحظات: {notes}',
    fixInWord: 'صحّح هذه الأسئلة في ملف Word وارفعه مرة أخرى. الأسئلة المستوردة لن تتكرر',
    imported: 'تم استيراد الأسئلة. عددها: {count}',
    skipped: 'أسئلة لم تُستورد لأنها أصبحت موجودة في البنك. عددها: {count}',
    sameFile: 'استُورد هذا الملف من قبل بتاريخ {date}',
    allInBank: 'كل أسئلة هذا الملف موجودة في البنك',
  },
  exams: {
    title: 'الامتحانات',
    type: { MIDTERM: 'امتحان نصفي', FINAL: 'امتحان نهائي', ADDITIONAL: 'امتحان إضافي', DEMO: 'امتحان تجريبي' },
    state: {
      CANCELLED: 'ملغى', DRAFT: 'مسودة', RELEASED: 'ظهرت النتائج', PUBLISHED: 'منشور', RUNNING: 'جارٍ', ENDED: 'انتهى',
    },
    nameRequired: 'اسم الامتحان مطلوب',
    nameTaken: 'يوجد امتحان بهذا الاسم في هذا المقرر',
    percentageInvalid: 'النسبة يجب أن تكون أكبر من 0 ولا تزيد على 100',
    pointsInvalid: 'النقاط يجب أن تكون أكبر من 0 ولا تزيد على 100',
    tooManyQuestions: 'الحد الأقصى 200 سؤال في الامتحان',
    notEnough: 'لا توجد أسئلة كافية. المتاح: سهل {easy}، متوسط {medium}، صعب {hard}',
    countRequired: 'أدخل عدد الأسئلة',
    endBeforeStart: 'نهاية الامتحان يجب أن تكون بعد بدايته',
    endPassed: 'موعد نهاية الامتحان مضى',
    durationInvalid: 'المدة يجب أن تكون بين 1 و600 دقيقة',
    durationTooLong: 'مدة الامتحان أطول من الفترة بين بدايته ونهايته',
    cannotPublish: 'لا يمكن نشر الامتحان. ينقصه: {list}',
    startsNow: 'سيبدأ الامتحان فورًا',
    cannotUnpublish: 'بدأ طلاب هذا الامتحان، فلا يمكن إرجاعه إلى مسودة',
    startInFuture: 'بدأ طلاب هذا الامتحان، فلا يمكن نقل بدايته إلى موعد لم يأتِ بعد',
    inExam: 'موجود في الامتحان', changedInBank: 'تغيّر هذا السؤال في البنك',
    alsoInBank: 'صحّح السؤال في بنك الأسئلة أيضًا',
    shuffleQuestions: 'خلط ترتيب الأسئلة', shuffleOptions: 'خلط ترتيب الخيارات',
    releaseAt: 'تظهر النتائج للطلاب بتاريخ {date} في {time}',
    releaseWaits: 'النتائج متوقفة حتى يُبت في طلبات الامتحانات التعويضية. عددها: {count}',
    followUp: 'تحتاج إلى متابعة', empty: 'لا توجد امتحانات',
    action: {
      add: 'إضافة امتحان', addDemo: 'إضافة امتحان تجريبي', pick: 'اختيار من البنك', random: 'اختيار عشوائي',
      copy: 'إضافة أسئلة من امتحان آخر', refreshQuestion: 'تحديث السؤال', correct: 'تصحيح السؤال', undo: 'تراجع',
      publish: 'نشر الامتحان', unpublish: 'إرجاع إلى مسودة', cancel: 'إلغاء الامتحان', preview: 'معاينة',
    },
  },
  makeups: {
    requestsTitle: 'طلبات الامتحانات التعويضية', noRequests: 'لا توجد طلبات',
    notEnrolled: 'الطالب ليس مسجلًا في هذا المقرر',
    stillOpen: 'للطالب امتحان تعويضي لم ينتهِ بعد',
    action: { request: 'طلب امتحان تعويضي', withdraw: 'سحب الامتحان التعويضي' },
    sent: 'تم إرسال الطلب', tooLate: 'انتهت مهلة طلب الامتحان التعويضي', alreadySent: 'أرسلت طلبًا لهذا الامتحان من قبل',
    state: { WAITING: 'قيد المراجعة', ACCEPTED: 'مقبول', REJECTED: 'مرفوض' },
  },
  examIntro: {
    title: 'أسئلة قبل الامتحان', open: 'سؤال مفتوح', checkboxes: 'مربعات اختيار', required: 'مطلوب',
    boxRequired: 'نص كل مربع مطلوب', tooMany: 'الحد الأقصى 10 أسئلة قبل الامتحان', copy: 'نسخ من امتحان آخر',
  },
  // NEW TEXTS: not in the requirements, for the project owner to review
  examsNew: {
    missing: { dates: 'البداية والنهاية', duration: 'المدة', questions: 'الأسئلة' },
    outsideSemester: 'خارج تواريخ الفصل',
    onlyInExam: 'نسخة لامتحان واحد، ولم يتغير بها السؤال في البنك',
    withdrawn: 'سُحب الامتحان التعويضي',
    reading: 'جارٍ قراءة الملف…', chooseFile: 'اختر ملف Word', correctAnswer: 'الإجابة الصحيحة', points: 'النقاط',
    includeUsed: 'مع أسئلة الامتحانات الأخرى لهذا المقرر', removed: 'أُزيل من الامتحان',
    addIntro: 'إضافة سؤال قبل الامتحان', addBox: 'إضافة مربع', introCount: 'أسئلة قبل الامتحان. عددها: {count}',
  },
} as const
```

Everything in `examsNew` is not in the requirements and needs the review of the project owner. The messages of 11.6 for an empty reason, and "تراجع", are those of AS. A reason or note with more than 500 characters gets "النص أطول من الحد المسموح".

## 14. Audit entries

The actions of 15.1 and `exam_intro_changed` join `AuditAction`. Every entry about an exam has `examId` and `offeringId`, and `warnings` when some were confirmed.

| Action | `details` |
|--------|-----------|
| `question_created`, `question_hidden`, `question_shown` | `subjectId`, `questionId` |
| `question_updated` | the same, `old` and `new` version |
| `questions_imported`, `questions_import_hidden` | `subjectId`, `importId`, `count` |
| `exam_created` | `type`, `percentage` |
| `exam_updated` | `old` and `new` with the changed fields only |
| `exam_questions_changed`, `exam_corrected` | one of `added`, `removed`, `returned`, `moved` (question IDs), `points` (ID, old, new), `updated`, `corrected` (ID, old and new version) |
| `exam_published`, `exam_unpublished`, `exam_cancelled` | - |
| `exam_restored` | `published` |
| `makeup_requested`, `makeup_rejected` | `requestId`, `studentId` |
| `makeup_granted` | `makeupId`, `studentId`, dates, `request`: whether it accepted one |
| `makeup_updated`, `makeup_withdrawn` | `makeupId`, `studentId`; `old` and `new` dates |
| `exam_intro_changed` | `old` and `new` IDs |

No text, option, correct answer, reason or note (12.7, 15.2). One entry per makeup exam, with the warnings of this student. A new question inside an exam gives two entries, one for the bank and one for the exam.

## 15. Testing

| Level | Scenarios |
|-------|-----------|
| Unit | `text.ts`, `content.ts`, `rules.ts`: every limit and one step beside it. Reader and parser: every row of 5.2 to 5.13 and §4.2 |
| Unit | Exact texts; secrecy of files (§9); `offering.create` only in one place; only the operations write to the 10 tables |
| Integration | Constraints and triggers; each operation with success, each error, each warning with and without confirmation, its entry, and a rollback when the entry fails |
| Integration | Release: the cases of §7.1, random stories, `stateOf` against `examState`. Practice filter against the second calculation |
| Integration, parallel | The table of §6.2 |
| Integration | Secrecy test of §9. The matrix of §12, with the IDs of others |
| Speed | 5,000 questions: preview, import, search. 500 starts |
| End-to-end, 360 px | Admin imports a file, corrects the selection and imports; teacher picks questions, writes one, publishes; admin corrects after a start; request and makeup exam; lost connection keeps the form; logout and back button |

**Already tried** with a trial version of the code on PostgreSQL 16.16:

| Test | Result |
|------|--------|
| Schema and raw SQL, also behind all migrations of `master` of 2026-12-27 (login without a password); backfill of existing offerings | Valid, no difference |
| Word files | 107 tests, among them 1,500 randomly damaged files, bombs, false sizes, entities, and files made by macOS and by the package `docx` |
| Operations, release, parallel, secrecy, database, clock, upload route | 51 tests; the numbers are in §3 to §11 |
| Texts, body size | In Chromium with a production build (§3.1, §11.4) |

**Not tried:** files made by Word itself. The owner has none: there are six made-up samples and made-up variants (`tests/unit/question-import/word-habits.test.ts`). The pages and Server Actions of §11, Safari and Firefox, the second font on real phones, and everything of spec 7 except a replacement for its attempts.

**Seed** (15.6): 60 generated questions of all difficulties in two banks, one hidden, one import, exams in each of the six states relative to the real date, one with questions before the exam, one makeup exam, one undecided request.

## 16. Requirements coverage

Each entry: criterion → section. A script checked that all 147 criteria appear once and that every section exists.

| Requirement | Criterion → section |
|---|---|
| 1. Warnings | 1.1 → 8.2, 8.7; 1.2 → 8.7, 13; 1.3 → 8.2, 13 |
| 2. Bank pages | 2.1 → 2.1, 11.1; 2.2 → 11.1; 2.3 → 11.2, 12; 2.4 → 11.1, 11.5; 2.5 → 3.2, 3.3; 2.6 → 3.3; 2.7 → 12; 2.8 → 13; 2.9 → 3.3 |
| 3. Adding | 3.1 → 2.1, 2.2; 3.2 → 11.5; 3.3 → 8.3, 13; 3.4 → 3.2; 3.5 → 3.1; 3.6 → 3.1, 3.4; 3.7 to 3.8 → 3.2, 6.2, 8.3; 3.9 → 11.5 |
| 4. Editing, hiding | 4.1 → 8.3, 12; 4.2 → 5, 11.1; 4.3 → 5; 4.4 → 8.3; 4.5 → 8.3; 4.6 → 8.5, 13; 4.7 → 2.2, 2.3; 4.8 → 6.2, 11.5 |
| 5. Word format | 5.1 → 4.1, 11.1; 5.2 to 5.4 → 4.1, 4.2; 5.5 to 5.10 → 4.1; 5.11 to 5.12 → 4.1, 4.3, 13; 5.13 → 4.1 |
| 6. Importing | 6.1 → 11.1, 11.4; 6.2 → 4.1, 4.2, 11.4; 6.3 → 4.2; 6.4 to 6.6 → 4.3; 6.7 → 4.4; 6.8 → 13; 6.9 → 4.4; 6.10 → 4.3; 6.11 → 4.5; 6.12 → 4.2, 4.4; 6.13 → 8.3, 11.1 |
| 7. Exams | 7.1 → 2.2, 8.4; 7.2 to 7.3 → 8.4; 7.4 → 2.3, 13; 7.5 → 8.4, 13; 7.6 → 2.3, 8.4; 7.7 → 2.1, 17 |
| 8. Exam questions | 8.1 → 11.5; 8.2 to 8.4 → 8.5; 8.5 → 8.1, 14; 8.6 → 8.5; 8.7 → 8.1, 2.3; 8.8 → 8.5, 11.1; 8.9 to 8.10 → 5; 8.11 → 2.1, 6.2; 8.12 → 6.2, 6.3 |
| 9. Dates, states | 9.1 → 2.1, 11.5; 9.2 to 9.3 → 8.4; 9.4 → 8.7, 13; 9.5 → 8.4, 11.1; 9.6 → 8.4; 9.7 → 9, 17; 9.8 → 8.4; 9.9 → 7.1; 9.10 → 9, 11.1 |
| 10. Lock, corrections | 10.1 → 8.7; 10.2 → 6.1, 6.2; 10.3 → 8.2; 10.4 → 5; 10.5 → 2.3, 8.5, 8.7; 10.6 → 5; 10.7 → 8.4; 10.8 → 8.4, 12; 10.9 → 8.2, 7.1; 10.10 → 8.4; 10.11 → 2.2; 10.12 → 8.2, 17 |
| 11. Makeup exams | 11.1 → 2.1, 17; 11.2 to 11.5 → 8.6; 11.6 to 11.7 → 8.6, 13; 11.8 → 11.3; 11.9 → 11.1; 11.10 → 8.6; 11.11 → 11.2, 12; 11.12 → 8.6, 8.7; 11.13 → 8.4 |
| 12. Release, secrecy | 12.1 to 12.3 → 7.1; 12.4 → 7.1, 13; 12.5 → 9; 12.6 → 7.2; 12.7 → 9, 14; 12.8 → 9 |
| 13. Exam pages | 13.1 to 13.2 → 11.1; 13.3 → 11.2; 13.4 to 13.5 → 11.1, 11.2; 13.6 → 13; 13.7 → 12; 13.8 → 11.5 |
| 14. Permissions | 14.1 → 12; 14.2 → 8.2, 12; 14.3 to 14.4 → 12, 6.1; 14.5 to 14.6 → 12; 14.7 → 11.4, 12 |
| 15. Audit | 15.1 to 15.2 → 14; 15.3 → 5, 6.3; 15.4 → 7.1; 15.5 → 6.3; 15.6 → 15 |
| 16. Before the exam | 16.1 → 10, 12; 16.2 to 16.3 → 2.1, 10; 16.4 → 10, 13; 16.5 to 16.7 → 10; 16.8 → 11.1, 13; 16.9 → 14 |

## 17. What later specs get

| Spec | Uses |
|------|------|
| 7 `exam-taking` | `shareExam()` as the first lock of a start, an answer and a submission. Inside: published, not cancelled, own period, and **not released** for a start in the exam itself (12.3). Targets for its keys: `exam_questions (id, exam_id)`, `exam_makeups (id, exam_id, student_id)`. An answer stores the exam question and the option key |
| 7 | Fills `startedStudents()` and `answeredIntro()`. One attempt is one entry with `makeupId` |
| 7 | `studentQuestions()`, `resultsVisible()`, `text_corrected_at` and `added_at` for ET 8.2 and 8.4 on the server only, `MakeupRequest`, `QuestionText` |
| 7 | A place for its deadlines: `updateExam`, `cancelExam`, `restoreExam`, `changeMakeup` and `withdrawMakeup` hold the lock of the exam. If it stores deadlines, it calculates them again there (ET 8.6) |
| 7 | The class of a student comes from the saved enrollment, never from the address or a form (7.7) |
| 8 `grades` | `exams.percentage`, `points`, `state`, `examReleases()`, `isVisibleTo()`. One call for W49 to W52 at the places of §8.7. The activities of 20% next to `createOfficialExams()` |
| 9 `results-publishing` | `examReleases()`: `released` and `at`. `corrected_at`. `loadVersion()` with the correct answer, only after the release |
| 10 `practice-exams` | `pickForPractice()`. Two more files may read `answer_keys`: `practice-results.ts`, `question-reports.ts`. A practice question stores question and version. Editing and hiding a reported question are the operations of §8.3 |

500 students can start in the same second (§6.2). Spec 7 must keep it so: no lock on the subject, no `FOR UPDATE` on the exam, and no update of the exam row in a start.

## 18. Changes of the requirements (approved)

Approved on 2026-12-27, and already in requirements.md. **Build P1 as in the new text**: `unpublishExam` sets `releasedAt: null`, and the row "Returned to a draft after the release" in §7.1 becomes: hidden as a draft; published again: released only when the conditions of 12.1 are true again.

| Criterion | Problem | New text |
|-----------|---------|----------|
| P1: 12.1, last sentence | An exam was released, but nobody took it. Admin or a teacher returns it to a draft, sets new dates and publishes it again. By the present text it is released at once: students see the answers before the new exam, and nobody can start it. Admin sees only W30 | From then on it SHALL stay released, except WHILE it is cancelled or a draft; an exam that was returned to a draft (9.8) SHALL be released again only when all of these are true after it was published again |
| P2: 9.6 | A draft whose end has passed could be published, and an exam that nobody can take would exist | WHEN the dates, the duration or all questions are missing, THE system SHALL NOT publish the exam and SHALL show "لا يمكن نشر الامتحان. ينقصه: [list]"; WHEN its end has passed, it SHALL refuse with "موعد نهاية الامتحان مضى"; it SHALL refuse with the first text a change that would leave a published exam without one of them |

P1 is `releasedAt: null` in `unpublishExam`, and in `restoreExam` when it gives a draft.

## 19. Changes to earlier specs, risks, build order

**`academic-structure`**

| Where | Change |
|-------|--------|
| The one place that inserts an offering | Calls `createOfficialExams(c, offeringId)` in the same transaction. The tasks for `createClass` and `addClassSubject` are still open on `master` (2026-12-27), so they can build one common function for it from the start |
| `change.ts` | `Change` gets `clock` and `role`; the warnings of `Outcome` get `adminOnly?: true`; `readClock(change)` for later locks; `runAction` passes on every answer of an operation. The third parameter `lock` of `runChange` and `refused` are those of LA §15; here `lock` is `null`. The audit entries go through `recordChange()` of `master` |
| `calendar.ts` | `hebronMoment(day, time)`, beside `hebronNow()` of LA (§11.5) |
| `warnings.ts`, texts | W27 to W36, behind W19 to W26 of LA |
| `updateAcademicYear` | Nothing. The exam pages show "خارج تواريخ الفصل" (LA 4.11) |
| `useChange`, `WarningDialog` | §11.5; with `adminOnly` the dialog has only "رجوع" and the text of 1.3 |

**`foundation-auth`:** the names in `AuditAction`; `experimental.proxyClientMaxBodySize`; the scan test accepts the new route; `yauzl` and `saxes` in `package.json`; the second font with its licence; navigation and seed. **`books-library`:** `deleteOldPreviews` joins its hourly timer; its note that Next.js keeps 10 MB of a body becomes 11 MB. The route for the parts of a book is not touched.

**`lectures-attendance`: one function for the origin check.** LA has `isSameOrigin(request)` in `src/lib/http/save-route.ts`, BL has `hasOwnOrigin(headers)` in `src/lib/security/origin.ts`. Both do the same. **`hasOwnOrigin` stays**: it is in the folder for security, needs only the headers, and does not depend on a kind of route. `save-route.ts` keeps `readInput`, `answer` and `forbidden` and loses `isSameOrigin`; its route calls `hasOwnOrigin(request.headers)`. The scan test of FA then asks for this one name in every route that changes data.

**Risks**

| Risk | Answer |
|------|--------|
| Files of the academy look different from the generated ones | The owner decided on 2026-12-27: the site shows the format of 5.1, and there are no real files to test. The preview shows every problem and changes nothing |
| `saxes` had no release since 2021 | It is small and complete, and `jsdom` depends on it. It sits behind one function, `parseXml()`, so it can be replaced |
| Somebody adds a student page that reads the wrong query | The three tests of §9 |
| A correction puts another meaning into an option | §5: the dialog shows both texts |
| Law changes the summer time | D11: a note in the guide for admin |
| Uploads of several admins at once | Up to about 130 MB of memory each. Only admins can upload, and each one at most 3 files at the same time: the next one gets `auth.busy` |

**Build order for the tasks**

1. Packages, schema, raw SQL, constraint tests, backfill
2. `text.ts`, `content.ts`, second font, `QuestionText`
3. Locks and `openExam`, changes in AS, `createOfficialExams`
4. Bank: operations, queries, pages for admin and teacher
5. Word files: reader, parser, attack tests; then route, preview, import, imports page
6. Exams: rules, create, settings, publish, cancel
7. `exam-release.ts` with the random stories, then `practice-questions.ts`
8. Questions of an exam: picker, random, copy, points, corrections
9. Makeup exams and requests, `MakeupRequest`
10. Questions before the exam
11. Exam lists, follow-up filter, dashboards, preview, additions to the pages of offerings
12. Secrecy tests, parallel tests, permission matrix, seed, end-to-end tests, check of all criteria
