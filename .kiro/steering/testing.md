---
inclusion: fileMatch
fileMatchPattern: ["tests/**/*"]
---

# Testing Guidelines

## Test Coverage Priorities

1. **Security**: Authorization checks for every role and data access path
2. **Grade calculations**: Subject, semester, year, overall averages with repeated subjects
3. **Exam timing**: Start dates, end dates, makeup exams, answer visibility
4. **Year 3 recitation**: No automatic move to year 3 without the 2 juz' recitation; admin gets a warning and can continue
5. **Data integrity**: Soft deletes preserve history, audit logs capture changes

## Unit Tests (Vitest)

Test business logic in isolation:

```ts
// tests/unit/grades/calculations.test.ts
import { describe, it, expect } from 'vitest'
import { calculateSemesterGrade } from '@/lib/grades'

describe('calculateSemesterGrade', () => {
  it('returns average of subject grades', () => {
    expect(calculateSemesterGrade([80, 90, 70])).toBe(80)
  })
  
  it('handles repeated subjects correctly', () => {
    // Test that only latest grade is used
  })
})
```

Mock Prisma client for database-dependent functions:

```ts
import { mockDeep, mockReset } from 'vitest-mock-extended'
import { PrismaClient } from '@prisma/client'

const prismaMock = mockDeep<PrismaClient>()
```

## Integration Tests (Vitest)

Test Server Actions and API routes with a test database:

```ts
// tests/integration/exams/submit-exam.test.ts
import { submitExam } from '@/app/actions/exams'

it('prevents submission before start date', async () => {
  const result = await submitExam({ examId: 'future-exam', answers: [] })
  expect(result.success).toBe(false)
  expect(result.error).toBe('exam.not-started')
})
```

Use a separate test database. The audit log triggers block DELETE and TRUNCATE, so reset by recreating the test database, never by cleaning tables.

Speed of the grades in a large academy, not in the normal run, about 2 minutes on a quiet computer: `GRADES_SPEED=1000 npx vitest run --project integration tests/integration/grades/speed.test.ts --disable-console-intercept` (the number of students; it prints a table and fails above a limit).

## E2E Tests (Playwright)

Test critical user flows:

```ts
// tests/e2e/exam-flow.spec.ts
test('student completes exam and sees confirmation', async ({ page }) => {
  await loginAsStudent(page, 'student1')
  await page.goto('/exams/midterm-fiqh')
  
  // Answer questions
  await page.click('[data-testid="option-1-answer-2"]')
  
  // Submit
  await page.click('button:has-text("إرسال")')
  
  // Verify confirmation, no grade shown
  await expect(page.locator('text=تم إرسال الإجابات')).toBeVisible()
  await expect(page.locator('text=الدرجة')).not.toBeVisible()
})
```

Test on mobile viewport (360×640) and desktop (1280×720).

Many students use an iPhone. So the project `webkit` runs the files of the student side, and every page once with its contrast, size, names, keyboard and script errors. The list is `testMatch` in `playwright.config.ts`: add a new file with something for students. What a test must know about Safari:

- Tab goes only to fields, and Option+Tab to everything: use `pressTab()` from `lecture-checks.ts`
- A tapped button gets no focus by itself. `Button` takes it, so a test may expect it
- `page.goto()` cancels a `router.refresh()` that still runs, and Next.js then loads the old page again: wait with `refreshed()`
- Sometimes a page never ends its loading, although it is complete: take `test` from `tests/e2e/test.ts`, not from Playwright
- CDP exists only in Chromium
- Arabic texts of `Intl` differ in each browser: use the functions of `src/lib/i18n/format.ts`
- `webkit` shares the database with the other projects: take numbers from `projectNumber()` in `db.ts`

## Permission Tests

For every sensitive operation, test all three roles:

```ts
describe('grade modification', () => {
  it('allows admin to change grades after release', async () => {
    // Test admin can modify
  })
  
  it('prevents teacher from changing grades after release', async () => {
    // Test teacher gets rejection
  })
  
  it('prevents student from accessing grade modification', async () => {
    // Test student gets unauthorized
  })
})
```

## Arabic UI Tests

Test with Arabic content:

```ts
test('displays Arabic error message for invalid login', async ({ page }) => {
  await page.goto('/login')
  await page.fill('[name="phoneNumber"]', '0599123456')
  await page.fill('[name="idNumber"]', '999999999')
  await page.click('button:has-text("تسجيل الدخول")')
  
  await expect(page.locator('text=بيانات الدخول غير صحيحة')).toBeVisible()
})
```

## Test Data

Use factories or fixtures for consistent test data:

```ts
// tests/fixtures/students.ts
export const createTestStudent = (overrides = {}) => ({
  id: 'student-1',
  phoneNumber: '0599123456',
  idNumberHmac: computeIdNumberHmac('123456789'),
  idNumberLast4: '6789',
  classId: 'class-1',
  ...overrides
})
```

## Continuous Integration

Run tests on every pull request:
- Unit tests (fast, run first)
- Integration tests (medium, run in parallel)
- E2E tests (slow, run critical paths only on PR, full suite on main branch)

Fail build if any test fails or coverage drops below threshold.
