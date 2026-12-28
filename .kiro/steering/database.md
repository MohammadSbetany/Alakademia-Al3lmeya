---
inclusion: fileMatch
fileMatchPattern: ["prisma/**/*", "src/lib/db/**/*"]
---

# Database Guidelines

## Schema Design

Use Prisma schema with these principles:

- **Soft deletes**: add `deactivatedAt DateTime?` for accounts, never hard delete. A trigger on `users` refuses DELETE and TRUNCATE for everybody (migration `accounts_never_deleted`)
- **Audit trails**: include `createdAt`, `updatedAt` on all models
- **Dates**: use `@db.Timestamptz(3)` for every moment, stored in UTC. The exceptions are the lecture times below, and a calendar day in Asia/Hebron, such as the start of an academic year: use `@db.Date`, and convert it only in the query files with `toColumn` and `fromColumn` from `src/lib/academics/calendar.ts`
- **Lecture times**: a day with a time that the clock in Hebron shows is stored as `@db.Date` and `@db.Time(0)`, never as a moment, so a new clock rule cannot move it. Only the query files convert it, and raw queries return it as text (`YYYY-MM-DD`, `HH:MM`)
- **Names**: snake_case tables and columns in the database, through `@@map` and `@map`
- **History preservation**: never delete grades, attendance, or enrollments. Only a class, subject or academic year that no row points to can be deleted; the trigger `refuse_delete_in_use()` checks it
- Explicit foreign keys with `onDelete` behavior:
  - `Cascade` only for data without a history of its own (e.g. user → sessions). Never for exams, questions, grades or attendance
  - `Restrict` for referenced data (e.g. student → grades)
  - `SetNull` for optional relations

## Constraints

Enforce business rules at the database level:

```prisma
model User {
  id String @id @default(uuid()) @db.Uuid
  phoneNumber String @map("phone_number")  // Not unique - can be shared
  idNumberHmac String @unique @map("id_number_hmac")  // HMAC-SHA256, must be unique
  idNumberLast4 String @map("id_number_last4")  // Display only. 3 characters for a passport number with 6 or 7
  // ...
  @@map("users")
}

model Exam {
  id String @id @default(uuid()) @db.Uuid
  startDate DateTime @map("start_date") @db.Timestamptz(3)
  endDate DateTime @map("end_date") @db.Timestamptz(3)
  // Add check constraint in migration: endDate > startDate
}
```

For constraints Prisma doesn't support natively (like check constraints), add them in migrations with raw SQL.

A rule that must always be true belongs in the database when it can: a `CHECK`, a unique index, a foreign key, or a trigger. A trigger that reads another table is only safe without a lock when what it reads never changes; otherwise it locks the row (`FOR SHARE`).

- Every new constraint, unique index and trigger goes into `src/lib/db/queries/database-rules.ts`
- What the database cannot hold goes into `src/lib/db/queries/data-rules.ts`, with a break in `tests/integration/operations/check-data.test.ts`. `npm run check:data` reads both

## Indexes

Add indexes for:
- Foreign keys used in queries
- Filter conditions (e.g. `academicYear`, `semester`)
- Lookup fields (e.g. `phoneNumber` for login)

```prisma
model Grade {
  studentId String
  offeringId String
  
  @@index([studentId])
  @@index([offeringId])
  @@unique([studentId, offeringId])
}
```

## Search and order of Arabic texts

- One rule for every search: `foldText()` in `src/lib/arabic`, and the same rule in SQL, `fold_text()`. `users.search_name` and `subjects.search_name` are generated columns, so PostgreSQL keeps them in step. Use `containing()` or `containingPattern()` of `queries/like.ts` with them, never `ILIKE` on the name
- `search_name` is as personal as the name: never select, log or send it
- A change of the rule needs a migration that replaces the function and calculates `search_name` and `questions.search_text` again
- Order: the columns of names have the collation `ar-x-icu`, so `ORDER BY` is right. In the code: `compareArabic()`, never `.sort()` alone for names

## Migrations

- **Never edit** existing migrations in production
- Review generated migration SQL before applying
- Add manual SQL for complex constraints or data transformations
- Test migrations on a copy of production data
- Keep migrations idempotent where possible

## Precision for Grades

Store what people enter and what exams produce: points, entered grades and percentages, as `Decimal`. Calculate grades from them as exact fractions, and round only for display. Never store a rounded calculated grade and use it later: with 2 decimals, a student with exactly 60 could get 59.99 and fail.

## Enum Types

Use Prisma enums for fixed sets:

```prisma
enum Role {
  ADMIN
  TEACHER
  STUDENT
}

enum ExamType {
  MIDTERM
  FINAL
  ADDITIONAL
  DEMO
}
```

## Sensitive Data

- Never store the full ID number. Store `idNumberHmac` (HMAC-SHA256, for lookup and uniqueness) and `idNumberLast4` (for display)
- Never include ID numbers in logs or error messages
- Never return `idNumberHmac` from an API

## Query Patterns

Write reusable query functions in `lib/db/queries/`:

```ts
// lib/db/queries/students.ts
export async function getStudentWithGrades(studentId: string) {
  return db.student.findUnique({
    where: { id: studentId },
    include: {
      grades: {
        include: { offering: { include: { subject: true } } }
      }
    }
  })
}
```

Avoid inline Prisma queries in Server Actions or components. Centralize for consistency and testing.

## Changes and time limits

- Every change of the data since spec 2 (classes, lectures, exams, grades, books, practice) runs in `runChange()` (`src/lib/academics/change.ts`), with its audit entry in the same transaction; login and accounts have their own locks. The work can run again (deadlock, duplicate key, `commitBefore()`), so it changes nothing outside its transaction. After a wait for a further lock call `readClock()`. The rules and the one order of all locks: `academic-structure/design.md` §6
- Settings of the connection only in `SESSION_SETTINGS` (`src/lib/db/session-settings.ts`); `npm run db:deploy` saves them at the app role. A query ends after 30 seconds, a change after 10, a page that reads in one state after 20

## Migrations with several statements

Prisma 7 saves each statement of a migration for itself, so a migration that fails stays half applied. Start a new migration that has more than one statement with `BEGIN;` and end it with `COMMIT;`. Never change a migration that is already committed.

Migration names must sort in the order of merging. A new table needs an entry in `tests/integration/operations/rights.test.ts`. If the site deletes rows from it, the migration must also replace `set_site_rights()` with a longer list of tables.
