import { db } from '@/lib/db'
import { clock } from '@/lib/lectures/views'
import { countMissing, endedLectures, lecturePage, MISSING, allOf } from '@/lib/db/queries/lecture-pages'
import { explained } from './explain.ts'
const now = clock()
console.log('count', await countMissing(explained(), now))
const p = await lecturePage(explained(), { where: allOf([endedLectures(now)]), states: MISSING, order: 'DESC', page: 1 }, now)
console.log(p.total)
await db.$disconnect()
