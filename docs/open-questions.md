# Open Questions

Contradictions between the brief, steering files and skills that do not affect `foundation-auth`. Answer each one before writing the requirements of the spec it affects.

These specs do not exist yet, so the spec names below are proposed names.

| # | Question | Affects spec |
|---|----------|--------------|
| 1 | One question bank, or separate ones? | `question-bank`, `official-exams`, `practice-exams` |
| 2 | When do students see results if there are makeup exams? | `official-exams`, `grades`, `ready-results` |
| 3 | Who can see correct answers before the end date? | `question-bank`, `official-exams` |
| 4 | How exactly do practice exams work? | `practice-exams` |
| 5 | Where do answer explanations come from? | `question-bank`, `practice-exams` |
| 6 | Is there a daily limit on practice exams? | `practice-exams` |

## 1. One question bank, or separate ones?

**Affects:** `.kiro/specs/question-bank/`, `.kiro/specs/official-exams/`, `.kiro/specs/practice-exams/`

- [Brief, "Question bank and official exams"](product-brief.md#question-bank-and-official-exams): each book has one question bank. Teachers pick official exam questions from it, and students' practice exams use it too.
- [security.md, "Exam Content Secrecy"](../.kiro/steering/security.md#exam-content-secrecy): the official and practice question banks "must be separate databases/tables".

Practice exams show correct answers after submission. With one shared bank, a student could see an official exam question and its answer before the exam.

**Answer:**

## 2. When do students see results if there are makeup exams?

**Affects:** `.kiro/specs/official-exams/`, `.kiro/specs/grades/`, `.kiro/specs/ready-results/`

- [Brief, "Question bank and official exams"](product-brief.md#question-bank-and-official-exams): grades and correct answers stay hidden "until the exam END DATE".
- The same section: "Results are published only after all makeup exams end."

If results appear at the end date, a student with a later makeup exam could learn the answers from others.

**Answer:**

## 3. Who can see correct answers before the end date?

**Affects:** `.kiro/specs/question-bank/`, `.kiro/specs/official-exams/`

- [permission-review skill](../.kiro/skills/permission-review/SKILL.md), "Sensitive Operations": viewing answers before the end date is allowed for "nobody, including admin".
- [Brief, "Grades"](product-brief.md#grades): "Admin sees everything." Teachers also write exam questions, so they know the answers.

**Answer:**

## 4. How exactly do practice exams work?

**Affects:** `.kiro/specs/practice-exams/`

- **Source:** the [brief, "Books"](product-brief.md#books) calls them "AI practice exams". ["Practice exams"](product-brief.md#practice-exams) says questions are picked at random from the bank.
- **Number of questions:** ["Question bank and official exams"](product-brief.md#question-bank-and-official-exams) says "a maximum of 30". "Practice exams" says "30 questions".
- **Subjects:** "Practice exams" says "an enrolled subject". "Books" also allows subjects of past classes.

**Answer:**

## 5. Where do answer explanations come from?

**Affects:** `.kiro/specs/question-bank/`, `.kiro/specs/practice-exams/`

- [Brief, "Practice exams"](product-brief.md#practice-exams): after submission, students see explanations.
- [Brief, "Question bank and official exams"](product-brief.md#question-bank-and-official-exams): the imported Word files contain only the question text and the options.

**Answer:**

## 6. Is there a daily limit on practice exams?

**Affects:** `.kiro/specs/practice-exams/`

- [security.md, "Rate Limiting"](../.kiro/steering/security.md#rate-limiting): 50 practice exams per student per day.
- [Brief, "Practice exams"](product-brief.md#practice-exams): "Available to students at any time", with no limit mentioned.

**Answer:**
