import { expect, it } from 'vitest'
import { readSource, sourceFiles } from '../source-files'

// Every change of something that a grade is made of runs in the frame of grades §5. A new operation is found here

/** The queries that write exams, their questions, makeup exams, the percentages, the pass mark or the tables of the grades */
const QUERIES = [
  'lib/db/queries/academic-changes.ts', // New years and offerings, and the move of an offering to another year
  'lib/db/queries/academic-deletes.ts', // Only an academic year without classes and offerings, so without grades
  'lib/db/queries/exam-changes.ts',
  'lib/db/queries/exam-questions.ts',
  'lib/db/queries/exam-release.ts', // Writes down the release
  'lib/db/queries/grade-changes.ts',
  'lib/db/queries/makeups.ts',
]
const MODELS = 'exam|examQuestion|examMakeup|offering|academicYear|enteredGrade|examResultDecision|gradeRelease'
const TABLES = 'exams|exam_questions|exam_makeups|offerings|academic_years|entered_grades|exam_result_decisions|grade_releases'
const WRITES = new RegExp(
  `\\.(?:${MODELS})\\.(?:create|update|upsert|delete)|\\b(?:UPDATE|INSERT\\s+INTO|DELETE\\s+FROM)\\s+(?:${TABLES})\\b`, 'i'
)

const WRITERS = /\b(insertExam|saveExam|insertRows|saveRow|savePoints|savePercentages|savePassMark|insertEntr(?:y|ies)|insertDecisions|insertReleases|endReleases|insertMakeup|saveMakeup)\(/
const FRAME = /\b(?:withExamEffects|withGradeEffects|addRows)(?:<[^(]*>)?\(/

/** These need no frame, because no grade can change */
const WITHOUT = [
  'lib/exams/corrections.ts refreshQuestion', // After the first start only correctQuestion() changes a question
  'lib/exams/operations.ts publishExam', // Its end is still to come
  'lib/exams/questions.ts logContent', // Only the time of the correction
  'lib/exams/questions.ts moveQuestion',
  'lib/grades/activities.ts saveActivities', // Refuses final grades, and no student sees these grades before the release
  'lib/grades/operations.ts releaseGrades', // The beginning of a final grade, with W46 to W48 and W56
]

/** The functions at the top level of a file, by their names */
const functionsOf = (file: string) =>
  readSource(file).replace(/\/\*[^]*?\*\/|\/\/.*/g, '').split(/^(?=(?:export )?(?:async )?(?:const|function) \w)/m).slice(1)
    .map((source) => ({ name: `${file} ${/(?:const|function) (\w+)/.exec(source)![1]}`, source }))

it('only these queries write what a grade is made of', () => {
  const found = sourceFiles.filter((file) => WRITES.test(readSource(file)))
  expect(found.sort()).toEqual(QUERIES)
})

it('who calls them uses the frame', () => {
  const files = sourceFiles.filter((file) => !QUERIES.includes(file) && WRITERS.test(readSource(file)))
  expect(files).toEqual(expect.arrayContaining(['lib/exams/makeups.ts', 'lib/exams/operations.ts', 'lib/exams/questions.ts', 'lib/grades/operations.ts']))
  const callers = files.filter((file) => file !== 'lib/grades/effects.ts').flatMap(functionsOf).filter(({ source }) => WRITERS.test(source))
  expect(callers.length).toBeGreaterThan(10)
  expect(callers.filter(({ source }) => !FRAME.test(source)).map(({ name }) => name).sort()).toEqual(WITHOUT)
})
