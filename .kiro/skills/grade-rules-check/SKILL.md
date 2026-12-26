---
name: grade-rules-check
description: "Checks grade code of this site against the rules for percentages, partial grades, averages, repeated subjects, recitation and release. Use when writing or reviewing anything about grades or results."
---

# Grade Rules Check

## Description

Verify grade calculation logic against business rules: percentage weights, partial grades, repeated subjects, recitation blocking, and release timing. Use worked examples to validate.

## Instructions

When reviewing grade calculation code:

1. **Percentage Weights**
   - Default: Midterm 40%, Final 40%, Activities 20%
   - Verify admin can add/modify exam percentages
   - Confirm total must equal exactly 100%
   - Check that 0% (demo) exams don't affect grades
   - Verify scaling: exam points × (percentage / 100)
   - Test that changing percentages after release requires confirmation and recalculates

2. **Grade Hierarchy**
   - **Subject grade** = weighted sum of exams + activities
   - **Semester grade** = average of subject grades (equal weight)
   - **Year grade** = 50% semester 1 + 50% semester 2
   - **Overall grade** = average of completed years only
   - Verify each level calculation with worked examples

3. **Partial Grades**
   - Before all components exist, show partial grade (e.g., "34 of 40 so far")
   - Label clearly as partial
   - Don't count unfinished semesters/years in higher-level averages
   - Verify partial display logic at each hierarchy level

4. **Repeated Subjects**
   - Student max 3 subjects per semester (admin can continue after a warning)
   - Latest result replaces old one in averages
   - Repeated subject counts toward **original** study year only
   - Old result preserved in history, not deleted
   - Subjects not retaken keep their original grades
   - Test complex scenario: student in year 2, repeating 1 year-1 subject

5. **Recitation (تسميع الحزب)**
   - Pass/fail, NOT part of numeric grade averages
   - Recorded once per semester (2 per year)
   - Failing recitation shown separately, doesn't fail subject
   - **Year 3 rule**: a separate pass/fail recitation of 2 juz' (40 pages) in one session is needed to move to year 3. Semester recitations do not block
   - Verify this blocking happens even if academic grades pass

6. **Release Timing**
   - Exam grades auto-filled when the results are released (after the end date and the last makeup exam)
   - Correct answers hidden from students until the results are released
   - Wait for all makeups before showing results
   - Activities editable before subject release, audited after
   - Percentages that do not total 100%: admin can release the subject grade only after a warning and a confirmation

7. **Precision**
   - Keep full precision in calculations
   - Round only for display (1 decimal place)
   - Use Decimal type to avoid floating-point errors
   - Verify precision preserved through all calculation levels

8. **Worked Examples**

Provide and verify these scenarios:

**Example A: Simple semester**
- Subject 1: Midterm 80, Final 90, Activities 85 → (80×0.4 + 90×0.4 + 85×0.2) = 85
- Subject 2: 70, 80, 75 → 75
- Subject 3: 90, 95, 88 → 91.6
- Semester grade: (85 + 75 + 91.6) / 3 = 83.87 (display: 83.9)

**Example B: Repeated subject**
- Student took Fiqh in Year 1 Semester 1, got 50 (failed)
- Now in Year 2, retaking Fiqh, got 75
- Year 1 Semester 1 average recalculates using 75, not 50
- Year 2 calculations don't include Fiqh (counted in original year)

**Example C: Year 3 recitation**
- Student passed all Year 1 and Year 2 academic subjects (grades 60+)
- Did not pass the year 3 recitation (2 juz' in one session)
- Does not move to Year 3 automatically; admin gets a warning and can continue
- With a passed year 3 recitation, a failed semester recitation does not stop the move

## Example Usage

"Check the grade calculation module for correctness"
"Verify the repeated subject logic with worked examples"
"Test the year 3 recitation rule"
