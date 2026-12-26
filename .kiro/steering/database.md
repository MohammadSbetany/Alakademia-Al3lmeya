---
inclusion: fileMatch
fileMatchPattern: "**/prisma/**/*.{prisma,ts}"
---

# Database Guidelines

## Schema Design

Use Prisma schema with these principles:

- **Soft deletes**: add `deactivatedAt DateTime?` for accounts, never hard delete
- **Audit trails**: include `createdAt`, `updatedAt` on all models
- **History preservation**: never delete grades, attendance, or enrollments
- Explicit foreign keys with `onDelete` behavior:
  - `Cascade` only for true ownership (e.g. exam → questions)
  - `Restrict` for referenced data (e.g. student → grades)
  - `SetNull` for optional relations

## Constraints

Enforce business rules at the database level:

```prisma
model Student {
  id String @id @default(cuid())
  phoneNumber String  // Not unique - can be shared
  idNumber String @unique  // Must be unique
  // ...
}

model Exam {
  id String @id @default(cuid())
  startDate DateTime
  endDate DateTime
  // Add check constraint in migration: endDate > startDate
}
```

For constraints Prisma doesn't support natively (like check constraints), add them in migrations with raw SQL.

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

## Migrations

- **Never edit** existing migrations in production
- Review generated migration SQL before applying
- Add manual SQL for complex constraints or data transformations
- Test migrations on a copy of production data
- Keep migrations idempotent where possible

## Precision for Grades

Use `Decimal` type for grade values to avoid floating-point errors:

```prisma
model Grade {
  value Decimal @db.Decimal(5, 2)  // 0.00 to 100.00
}
```

Perform calculations in TypeScript with libraries like `decimal.js` or keep full precision until display.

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

- Store ID numbers in a separate table if full encryption/hashing is required
- Never include ID numbers in logs or error messages
- Consider column-level encryption for ID numbers in production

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
