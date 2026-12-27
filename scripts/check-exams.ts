// Before a new version: is a student in an exam, or does one start soon? It only reads
import { checkExams } from '@/lib/operations/check-exams'
import { runScript } from './run-script'

await runScript(async () => {
  if (process.argv.length > 2) return 'Usage: npm run check:exams (without anything behind it)'
  const { problems, warnings } = await checkExams()
  for (const text of problems) console.log(`WAIT  ${text}`)
  for (const text of warnings) console.log(`NOTE  ${text}`)
  if (problems.length > 0) return 'Do not stop the site now.'
  console.log(warnings.length > 0
    ? 'Nobody is in an exam. You can start the new version, but do it quickly.'
    : 'Nobody is in an exam, and none starts soon. You can start the new version.')
})
