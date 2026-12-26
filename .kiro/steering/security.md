---
inclusion: always
---

# Security Requirements

## Authorization

**Every data access must check permissions on the server.**

Never trust client-side checks. Enforce authorization in:
- Server Actions
- API routes
- Database queries (use row-level security where appropriate)

```ts
// ✅ Right
export async function getStudentGrades(studentId: string) {
  const user = await getCurrentUser()
  if (user.role !== 'admin' && user.id !== studentId) {
    throw new UnauthorizedError()
  }
  return db.grade.findMany({ where: { studentId } })
}
```

## Role-Based Access

- **Admin**: full access, no restrictions
- **Teacher**: only their assigned offerings
- **Student**: only their own data (grades, attendance, enrolled subjects)

Before any query that filters by offering, verify teacher assignment.

Before any query for student data, verify the requesting user is that student or an admin.

## Sensitive Data Protection

### ID Numbers
- **Never log** ID numbers in application logs, error messages, or audit trails
- **Mask in UI**: show only last 4 digits (`****1234`)
- Hash or encrypt at rest if feasible
- Use separate lookup tables to avoid joining ID numbers into reports

### Exam Content Secrecy
- **No API endpoint** that returns correct answers before exam end date
- **No preview** of questions for students before exam starts
- After exam starts, questions visible but correct answers hidden until end date
- After submission, show only confirmation - no immediate score or feedback
- Official question bank and practice question bank must be separate databases/tables

### Book Extracted Text
- **Never expose** in any student or teacher API
- No search endpoints that return extracted text
- Admin-only access through dedicated approval UI
- Audit all edits to extracted text

## Secrets Management

- **Never commit** API keys, database URLs, or S3 credentials
- Use environment variables (`.env.local` for development, secrets manager for production)
- Validate environment variables at startup with Zod schema
- Rotate credentials regularly

## Rate Limiting

- **Login attempts**: 5 failures → lock account for 15 minutes
- **Practice exam generation**: 50 per student per day (configurable)
- **API endpoints**: general rate limit per IP and per user

## Input Validation

- **All inputs** validated with Zod before business logic
- Sanitize file names for S3 uploads
- Validate file types (only PDF for books, only DOCX/TXT for extracted text, only specific Word formats for question imports)
- Check file sizes before accepting uploads

## Audit Logging

Log these security-relevant events with timestamp, user ID, and IP:
- Failed login attempts
- Account deactivation
- Grade changes after release
- Attendance corrections
- Exam percentage changes after grade release
- Student enrollment/removal from offerings
- Extracted text edits

**Never log**: ID numbers, exam answers, or extracted book text content
