import { hebronDay } from '@/lib/academics'
import { seedAcademics } from './academics'
import { seedBook } from './books'
import { seedExams } from './exams'
import { seedGrades } from './grades'
import { printGuide } from './guide'
import { seedLectures } from './lectures'
import { seedPeople } from './people'
import { seedPractice } from './practice'
import { seedQuestions } from './questions'
import { seedReadyResults } from './ready-results'
import { SeedError, type World } from './tools'

/**
 * The parts, in their order. Each one looks for what it made before, so the seed can run again on every day, and leaves
 * alone what someone has changed by hand. A later spec adds its own file and one line here.
 */
const PARTS: [name: string, run: (world: World) => Promise<void>][] = [
  ['book', seedBook],
  ['lectures', seedLectures],
  ['questions', seedQuestions],
  ['exams', seedExams],
  ['practice', seedPractice],
  ['grades', seedGrades],
  ['ready results', seedReadyResults],
]

/** All test data, with dates relative to `now`. It uses the operations of the site, so rules and audit entries are real */
export async function seedAll(now: Date): Promise<World> {
  const today = hebronDay(now)
  const people = await seedPeople()
  const world: World = { ...(await seedAcademics(now, today, people)), now, today, people, skipped: [] }
  for (const [name, run] of PARTS) {
    try {
      await run(world)
    } catch (error) {
      // For example after someone has ended an account or a class by hand. The other parts are still useful
      if (!(error instanceof SeedError)) throw error
      world.skipped.push(`${name}: ${error.message}`)
    }
  }
  printGuide(world)
  return world
}
