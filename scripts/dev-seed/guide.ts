import { ACCOUNTS, MORE_STUDENTS } from './people'
import type { World } from './tools'

const loginOf = ({ phoneNumber, idNumber }: { phoneNumber: string; idNumber: string }) => `${phoneNumber} / ${idNumber}`

/** What the project owner can look at with each account, in simple English. A later part adds its lines here */
const GUIDE: [who: string, login: string, look: string[]][] = [
  ['Admin', loginOf(ACCOUNTS.admin), [
    'Two academic years, five classes, and one subject that two classes share',
    'Waiting list: two students who passed and have no class yet',
    '/admin/grades/release: the حديث and العقيدة of the year before are released, السيرة of the year before is ready',
    '/admin/grades/results: the midterm of التفسير of student 4, who has a grade of admin and also an exam result',
    '/admin/grades/decisions: the student who waits for a decision, with a failed subject',
    '/admin/ready-results: the midterm of التفسير of the second year has two classes, one with a name in its message and one without full marks. Its final was corrected after the results',
    'Percentages: الحديث of this year adds up to 90 only. Its grades are partial',
    'Students in every situation: they have names that say it, for example the one who repeats a subject',
    'Lectures of the last weeks, today and the next weeks: one is cancelled, one was a mistake, one has no attendance yet',
    'Question banks: 60 made-up questions, one of them hidden, and two imports from Word files',
    'Exams in all six states, and one request for a makeup exam to decide',
    'The midterm of التفسير with its results: submitted, ended by the time, without answers, and a makeup exam. In the running midterm of الفقه, the answers to the questions before the exam',
    'Reports about questions: one is open, and one is closed',
  ]],
  ['Teacher 1', loginOf(ACCOUNTS.teacher), [
    'Two subjects with their students, and a sample book',
    'A lecture of today to record, from 8:10 in the morning until midnight. In the subject التفسير, one old lecture was forgotten',
    'Two question banks, and the exams of both subjects. You can finish and publish the final of التفسير',
    'The attempts of the students: who is in the running midterm now, and the results of the one that is over',
  ]],
  ['Teacher 2', loginOf(ACCOUNTS.otherTeacher), [
    'Four subjects of this year, and four of the year before',
    'A midterm that has ended. Its results wait for the decision of admin about a makeup exam',
  ]],
  ['Student who waits for a decision', loginOf(MORE_STUDENTS.undecided), [
    'Final grades of the year before: one subject passed, one failed',
  ]],
  ['Student 1', loginOf(ACCOUNTS.first), [
    'Partial grades, and the semester recitation: passed (student 2: not passed). The second semester has no required hizb',
    'Three subjects, and the sample book under "كتبي"',
    'Coming lectures, and attendance with present and absent',
    'A running midterm in الفقه that you can take, with questions before it, and a demo exam in التفسير',
    'The result of the midterm in التفسير, with the correct answers',
    'Practice exams in التفسير: one to continue, for a day after the seed, and one with its result. In الفقه, practice is closed until the running midterm is submitted',
  ]],
  ['Student 2', loginOf(ACCOUNTS.second), [
    'The same class as student 1. This student is in the midterm of الفقه now: continue it, for up to 10 hours after the seed',
  ]],
  ['Student 3', loginOf(ACCOUNTS.third), [
    'The evening class, a midterm of الفقه that is submitted and waits for its results, and a missed one with a request for a makeup exam',
    'Grades of التفسير: the midterm and the activities stay hidden until the results are released',
  ]],
  ['Student who repeats a subject', loginOf(MORE_STUDENTS.repeating), [
    'The class of the year before (passed), the second study year, and one subject again with the first study year',
    'Grades: الحديث was failed (45), and is taken again as a single subject',
  ]],
  ['Student who changed the class', loginOf(MORE_STUDENTS.transferred), [
    'The old and the new class. The attendance of the old class is still there',
  ]],
  ['Student who left', loginOf(MORE_STUDENTS.left), ['The old class with its book']],
  ['Student with full marks', loginOf(MORE_STUDENTS.topScorer), ['التفسير in the second study year: the results of the midterm and the final']],
  ['Evening student of the second year', loginOf(MORE_STUDENTS.secondYearEvening), [
    'The same subject in the other class, without full marks',
  ]],
]

export function printGuide({ skipped }: World): void {
  console.log('\nEach account logs in with its phone and ID number. What you can look at:')
  for (const [who, login, look] of GUIDE) {
    console.log(`\n${who} (${login})`)
    for (const line of look) console.log(`  - ${line}`)
  }
  if (skipped.length === 0) return
  console.log('\nLeft out, because this database was changed by hand:')
  for (const line of skipped) console.log(`  - ${line}`)
}
