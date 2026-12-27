import { beforeAll, expect, it } from 'vitest'
import { closeLectures } from '@/lib/lectures'
import { endMembership, transferStudent } from '@/lib/academics'
import { markAddedByMistake } from '@/lib/academics/placing'
import { at, codes, confirm, entriesOf, klass, member, saved, user, year } from '../academics/world'
import { mark, onDays, save, type Recorder } from './world'

// 12.10: W16 of academic-structure when a class with recorded attendance is marked "added by mistake"

const START = '2030-09-01'
const DAY = '2030-10-05'
const LATER = '2030-10-20'

let admin: Recorder
let y: string
beforeAll(async () => {
  admin = { id: await user('ADMIN'), role: 'ADMIN' }
  y = await year(2030)
})

async function inClass() {
  const c = await klass(y, 1, ['فقه@1'])
  const [s, friend] = [await user('STUDENT'), await user('STUDENT')]
  const { id } = await member(s, c, c.all, START)
  await member(friend, c, c.all, START)
  const [l] = await onDays(c.all[0], DAY)
  return { c, s, friend, id, l }
}
const mistake = (membershipId: string) => (confirmed: string[]) =>
  markAddedByMistake(at(admin.id, LATER), { membershipId, confirmed })

it('warns for a recorded status, and saves the warning in the audit entry', async () => {
  const { s, id, l } = await inClass()
  await saved(save(l, admin, [mark(s, 'ABSENT')]))
  const { entries } = await entriesOf(() => confirm('W16', mistake(id)))
  expect(entries).toMatchObject([
    { action: 'class_student_added_by_mistake', details: { studentId: s, warnings: [{ code: 'W16', params: {} }] } },
  ])
})

it.each(['CANCELLED', 'MISTAKE'] as const)('warns for a status of a lecture that is %s now', async (status) => {
  const { s, id, l } = await inClass()
  await saved(save(l, admin, [mark(s, 'PRESENT')]))
  await confirm('W25', (confirmed) => closeLectures(at(admin.id, LATER), { lectures: [l], status, confirmed }))
  await confirm('W16', mistake(id))
})

it('does not warn without a status, for one that was cleared, or for one of another student', async () => {
  const { s, friend, id, l } = await inClass()
  await saved(save(l, admin, [mark(s, 'PRESENT'), mark(friend, 'PRESENT')]))
  await saved(save(l, admin, [mark(s, null, 'PRESENT')], { when: `${DAY}T13:00:00Z` }))
  expect(codes(await mistake(id)([]))).toBe('saved')
})

it('warns only for the class with which the status was recorded, also when the enrollment moved', async () => {
  const { c, s, id, l } = await inClass()
  const next = await klass(y, 1, ['فقه@1'], c.o)
  await saved(save(l, admin, [mark(s, 'PRESENT')]))
  const { membershipId } = await saved(transferStudent(at(admin.id, LATER), {
    membershipId: id, classId: next.id, offeringIds: [], date: LATER, confirmed: [],
  }))
  expect(codes(await mistake(membershipId)([]))).toBe('saved')
  await confirm('W16', mistake(id))
})

it('still warns after the student left the class', async () => {
  const { s, id, l } = await inClass()
  await saved(save(l, admin, [mark(s, 'PRESENT')]))
  await saved(endMembership(at(admin.id, LATER), { membershipId: id, kind: 'LEFT', reason: 'x', endedOn: LATER }))
  await confirm('W16', mistake(id))
})
