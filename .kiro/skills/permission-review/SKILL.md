---
name: permission-review
description: "Reviews Server Actions, routes and database queries of this site for missing role checks and leaks of other people's data. Use after creating or changing anything that reads or changes data."
---

# Permission Review

## Description

Analyze Server Actions, API routes, or database queries to verify role-based access control and prevent unauthorized data access.

## Instructions

When reviewing an endpoint or data access function:

1. **Role Coverage**
   - Test each role explicitly: Admin, Teacher, Student
   - Verify Admin has full access when appropriate
   - Confirm Teacher only accesses their assigned offerings
   - Ensure Student only accesses their own data
   - Check for missing role checks (implicit assumptions)

2. **Authorization Placement**
   - Verify checks happen on the server (Server Action, API route, or query function)
   - Confirm no reliance on client-side authorization
   - Check authorization before any database query
   - Verify authorization cannot be bypassed by manipulating parameters

3. **Data Isolation**
   - Confirm students cannot access other students' grades, exams, or personal data
   - Verify teachers cannot access offerings they're not assigned to
   - Check for ID enumeration vulnerabilities (can user guess valid IDs?)
   - Ensure queries filter by user context, not just accept any ID

4. **Sensitive Operations**
   - Grade modifications after release (admin-only, audited)
   - Attendance (the offering's teachers until the end of the lecture day, then admin only; every change audited)
   - Account creation/deactivation (admin-only)
   - Exam percentage changes after release (admin-only, requires confirmation)
   - Viewing exam answers before the results are released (admin and the offering's teachers only, never students)

5. **Testing Scenarios**
   - Provide specific test cases for each role
   - Include negative tests (unauthorized attempts)
   - Test boundary conditions (e.g., teacher accessing exam during active period)
   - Check audit log coverage for security-relevant changes

6. **Reporting**
   - List missing authorization checks with severity
   - Show vulnerable code paths with line numbers
   - Provide secure implementation examples
   - Recommend test cases to prevent regression

## Example Usage

"Review the getStudentGrades Server Action for permission issues"
"Check the exam submission endpoint for all three roles"
"Analyze the grade modification API route for security"
