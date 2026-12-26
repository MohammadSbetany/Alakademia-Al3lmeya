---
name: arabic-mcq-generation
description: "Quality rules for Arabic multiple-choice questions. Use only when writing or checking questions for the question bank. The site itself never generates questions."
---

# Arabic MCQ Generation

## Description

Guidelines for generating, validating, and evaluating Arabic multiple-choice questions for the practice exam system (not applicable to this product since questions come from imported Word files, but useful for future AI-assisted question creation).

## Instructions

**Note**: The current product imports pre-written questions from Word files. This skill documents best practices if AI-assisted generation is added in the future.

## Question Quality Standards

1. **Content Requirements**
   - Based strictly on approved book text passages
   - Include source page number for every question
   - Cover easy, medium, and hard difficulty levels
   - Test understanding, not just memorization
   - Avoid trick questions or ambiguous wording

2. **MCQ Format**
   - Exactly 4 answer options
   - Exactly 1 correct answer
   - 3 plausible distractors (not obviously wrong)
   - Options of similar length and structure
   - No "all of the above" or "none of the above"
   - Randomize correct answer position (not always A or D)

3. **Arabic Language Quality**
   - Proper Modern Standard Arabic (MSA)
   - Correct tashkeel (diacritics) in religious terms
   - Consistent terminology with the textbook
   - Clear, unambiguous phrasing
   - No grammatical errors

4. **Religious Content Accuracy**
   - Quran verses must match Uthmanic text exactly
   - Hadith must match source wording exactly (cite collection and number)
   - Don't paraphrase or summarize sacred texts
   - Verify فقهي (jurisprudential) positions match the book's madhab

## Validation Schema

If generating questions, validate against this Zod schema:

```typescript
const MCQSchema = z.object({
  question: z.string().min(10).max(500),
  options: z.array(z.string().min(1).max(200)).length(4),
  correctAnswerIndex: z.number().int().min(0).max(3),
  explanation: z.string().min(10).max(300),
  sourcePage: z.number().int().positive(),
  difficulty: z.enum(['easy', 'medium', 'hard'])
})
```

## Validation Checks

1. **Structural Validation**
   - Exactly 4 distinct options (no duplicates)
   - One correct answer index
   - Non-empty question and explanation
   - Valid source page number

2. **Content Validation**
   - Question text exists in source book passage
   - Correct answer supported by source text
   - Distractors are plausible but clearly wrong
   - No unintentionally correct distractors

3. **Religious Text Validation**
   - If question contains Quran, verify exact match with Uthmanic text
   - If question contains hadith, verify exact wording
   - Cross-reference with trusted Islamic databases

4. **Rejection Criteria**

Reject and regenerate if:
- Options are not distinct
- Multiple correct answers possible
- Correct answer not in source material
- Quran/hadith text mismatched
- Grammatically incorrect Arabic
- Ambiguous or trick question
- Options of vastly different lengths

## Student Reporting

When a student reports a question:
- Flag for admin review
- Remove from rotation until resolved
- Track report reason and frequency
- Admin can edit or hide the question. Questions are never deleted
- Audit all question corrections

## AI Prompting (Future Use)

If implementing AI generation, use this prompt structure:

```
You are an Islamic studies expert creating practice questions.

Source text (page X): [passage]

Generate 1 multiple-choice question in Modern Standard Arabic that:
- Tests understanding of this specific passage
- Has exactly 4 options with 1 correct answer
- Includes a brief explanation
- Uses proper tashkeel for religious terms
- Matches Quran/hadith text exactly if quoted

Output JSON: { question, options: [4 strings], correctAnswerIndex, explanation, sourcePage }
```

## Example Usage

"Review the question generation logic for validation completeness"
"Check the question import process for format compliance"
"Verify Quran text validation in practice questions"
