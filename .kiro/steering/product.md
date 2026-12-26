---
inclusion: always
---

# Product Context

## Purpose

A web app for الأكاديمية العلمية للعلوم الشرعية (Islamic studies academy). Admin manages the program, teachers run offerings and grade students, students take exams and track progress.

## Roles

- **Admin**: full access, creates accounts, schedules, corrects data, sees everything
- **Teacher**: manages assigned offerings only (attendance, exams, grading)
- **Student**: reads books, takes exams, views own grades and attendance

## Glossary

Use these English code names consistently:

| Arabic Term | Code Name | Meaning |
|-------------|-----------|---------|
| الأكاديمية | academy | The institution |
| سنة دراسية | study-year | 1st, 2nd, 3rd, or 4th year of the program |
| عام أكاديمي | academic-year | September to June period, e.g. 2024-2025 |
| فصل دراسي | semester | Half of a study year (2 per year) |
| مادة | subject | A course with a book, e.g. Fiqh, Tafseer |
| الصف | class | A group of students in the same study year |
| مقرر | offering | A subject taught in a specific semester |
| كتاب | book | The textbook PDF for a subject |
| محاضرة | lecture | A scheduled class session |
| امتحان | exam | Midterm, final, or additional assessment |
| امتحان تجريبي | demo-exam | 0% weight practice exam set by teachers |
| اختبار تدريبي | practice-exam | Student-generated random questions |
| بنك الأسئلة | question-bank | Repository of questions per subject |
| أنشطة | activities | Non-exam grade component (20% default) |
| تسميع الحزب | recitation | Pass/fail Quran hizb memorization check |
| حزب | hizb | One of 60 divisions of the Quran |
| النتائج الجاهزة | ready-results | Admin page for sharing full-marks messages |

## Key Rules

- No public registration; admin creates all accounts offline
- Students max 3 subjects per semester (admin can continue after a warning)
- Repeated subjects count toward original study year
- Recitation is separate from grade averages
- Moving to year 3 needs the year 3 recitation: 2 juz' (40 pages) in one session, pass or fail. Semester recitations are recorded but do not block
- Academic rules warn admin but never block them
- Full-marks messages only for midterm and final
