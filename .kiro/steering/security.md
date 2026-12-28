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

- **Admin**: full access. Academic rules warn admin but never block them; the change is audited. Data protection still applies: no deleting of history or the audit log
- **Teacher**: only their assigned offerings. Books are the exception: a teacher keeps the books of every subject they ever taught, also after being removed from it
- **Student**: only their own data (grades, attendance, enrolled subjects)

Before any query that filters by offering, verify teacher assignment.

Before any query for student data, verify the requesting user is that student or an admin. A teacher may see the name and class of the students in their assigned offerings, and their data in those offerings only, plus the year 3 recitation result of these students.

## Sensitive Data Protection

### ID Numbers
- Login is only phone number + ID number, without a password. So the ID number is the secret of the account: never show or send a phone number together with any part of the ID number, except to admin
- **Never log** ID numbers in application logs, error messages, or audit trails
- **Mask in UI**: show only last 4 digits (`****1234`), and only the last 3 characters of a passport number with 6 or 7
- **At least 6 characters**, also when admin saves it: it is the secret of the account, so this is no rule that a warning can pass. A phone or ID number of another form gives admin a warning (`foundation-auth` Requirement 23)
- Never store the full number: store HMAC-SHA256 for lookup and uniqueness, plus the last 4 digits for display
- Never include the HMAC in logs, API responses or reports

### Exam Content Secrecy
- **No API endpoint** that returns correct answers to students before the results are released (after the end date and the last makeup exam). Admin and the offering's teachers can see them
- **No preview** of questions for students before exam starts
- After exam starts, questions visible but correct answers hidden until the results are released
- After submission, show only confirmation - no immediate score or feedback
- Official and practice exams share one question bank per subject. It stays the same when the book gets a new edition. Practice exams may contain questions of official exams and show their answers after the submission (owner, 2026-12-27); practice in a subject is closed while the student has an open exam in it. Never tell a student that a practice question is in an exam


## Secrets Management

- **Never commit** API keys, database URLs, or S3 credentials
- Use environment variables (`.env.local` for development, secrets manager for production)
- Validate environment variables at startup with Zod schema
- Rotate credentials regularly

## Rate Limiting

- **Login attempts**, counted within 15 minutes. Each lock lasts 15 minutes and shows the same message:
  - 5 failures for a phone + ID combination → lock that combination
  - 20 failures for a phone number → lock that phone
  - 20 failures for an ID number → lock that ID number
  - 200 failures from an IP → lock that IP
- **Practice exam generation**: 50 per student per day (configurable)
- **API endpoints**: general rate limit per IP and per user

## Input Validation

- **All inputs** validated with Zod before business logic
- Sanitize file names for S3 uploads
- Validate file types (only PDF for books, only DOCX for question imports)
- Check file sizes before accepting uploads

## Audit Logging

Log these security-relevant events with timestamp, user ID, and IP:
- Failed login attempts
- Account deactivation
- Grade changes after release
- All attendance changes
- Lecture changes
- Book uploads, replacements and changes
- Exam percentage changes after grade release
- Student enrollment, leaving, removal and transfer, in classes and offerings
- Teacher assignment and removal
- Year results (passed or failed)
- Deletion of an empty class, subject or academic year, with its name
- Question changes and imports, exam changes, publishing, corrections and makeup exams (only IDs, never the text or answers)
- Actions where admin continues after a rule warning

**Never log**: ID numbers or exam answers
