---
inclusion: always
---

# Code Structure and Organization

## Separation of Concerns

**Business logic lives in `src/lib/`, not in components or app routes.**

- UI components render and handle user interaction
- Server Actions orchestrate and validate
- Business logic functions do calculations and decisions
- Database queries stay in `src/lib/db/queries/`, one file per subject

## Example

❌ **Wrong**: Grade calculation in a component

```tsx
// app/grades/page.tsx
const semesterGrade = subjects.reduce((sum, s) => sum + s.grade, 0) / subjects.length
```

✅ **Right**: Business logic in lib

```tsx
// lib/grades/calculations.ts
export function calculateSemesterGrade(subjectGrades: number[]): number {
  return subjectGrades.reduce((sum, g) => sum + g, 0) / subjectGrades.length
}

// app/grades/page.tsx
const semesterGrade = calculateSemesterGrade(subjects.map(s => s.grade))
```

## Naming Conventions

- **Files**: kebab-case (`question-bank.ts`, `create-exam.ts`)
- **Components**: PascalCase (`ExamCard.tsx`, `GradeTable.tsx`)
- **Functions**: camelCase (`calculateYearGrade`, `validateExamDates`)
- **Constants**: SCREAMING_SNAKE_CASE (`DEFAULT_PASS_MARK`, `MAX_SUBJECTS_PER_SEMESTER`)
- **Database models**: PascalCase singular (`Student`, `Exam`, `QuestionBankItem`)

## Module Boundaries

Each `lib/` domain exports a clear public API through `index.ts`. Internal helpers stay private.

```
lib/grades/
├── index.ts              # Public API: calculateSemesterGrade, etc.
├── calculations.ts       # Core logic
└── validation.ts         # Grade constraints

lib/db/queries/
└── grades.ts             # Database access for grades
```

Import from the domain, not internal files:

```ts
import { calculateSemesterGrade } from '@/lib/grades'  // ✅
import { calculateSemesterGrade } from '@/lib/grades/calculations'  // ❌
```

## Error Handling

Return typed errors from business logic. Throw only for unexpected failures.

```ts
type Result<T> = { success: true; data: T } | { success: false; error: string }

export function validateExamDates(start: Date, end: Date): Result<void> {
  if (start >= end) return { success: false, error: 'exam.dates.invalid' }
  return { success: true, data: undefined }
}
```
