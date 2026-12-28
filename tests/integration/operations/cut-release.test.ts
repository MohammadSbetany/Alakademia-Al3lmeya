import { beforeEach, expect, it, vi } from 'vitest'
import { hebronDay } from '@/lib/academics/calendar'
import { db } from '@/lib/db'
import { waitingForResult } from '@/lib/db/queries/grade-lists'
import { stoppedMoves, tryAgain } from '@/lib/grades/automatic'
import { releaseGrades } from '@/lib/grades/operations'
import { insist, klass, membershipsOf, saved } from '../academics/world'
import { asAdmin, fill, gradeSchool, gradeStudent, NOW } from '../grades/world'
import { connectThroughProxy, cutAt } from './cut-world'

connectThroughProxy()

const B = 'b@2'
beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => {})) // It has the error of each cut

it('a release is saved or not, and nobody whose year result or move was cut off is forgotten', async () => {
  const s = await gradeSchool(0, [B])
  const next = await klass((await gradeSchool(0, [], { start: 2027 })).yearId, 2, ['التالية@1'])
  await db.class.update({ where: { id: s.c.id }, data: { nextClassId: next.id } })
  const newStudent = async () => {
    const student = await gradeStudent(s)
    await fill(s, student, B, 20, 20, '20')
    return student
  }
  const done = [`${s.c.name} MAIN 2026-09-01 PASSED`, `${next.name} MAIN 2027-06-20`]
  const seen = { nothing: 0, released: 0, result: 0, moved: 0 }

  let student = await newStudent()
  // Each query up to the commit of the release. After it, each round needs a new student, so only every seventh
  for (let query = 1; ; query += seen.released > 0 ? 7 : 1) {
    const { id, e } = student
    const release = () => insist((confirmed) =>
      releaseGrades(asAdmin(s.admin), { offerings: [{ offeringId: s.c.o[B], ready: [e[B]] }], confirmed }))
    const { cut, answer, saved: changed } = await cutAt(query, release)
    if (!changed) {
      expect(answer).toBeNull()
      seen.nothing += 1
      continue // The same student again
    }
    expect(await db.gradeRelease.count({ where: { enrollmentId: e[B], endedAt: null } })).toBe(1)
    const now = await membershipsOf(id)
    if (now.length === 2) seen.moved += 1
    else if (now[0].endsWith('PASSED')) {
      seen.result += 1
      expect((await stoppedMoves(db, [id], hebronDay(NOW))).get(id)).toEqual({ reason: 'ERROR' }) // On the waiting list, with "try again"
    } else {
      seen.released += 1
      expect(await waitingForResult(db, NOW, [id])).toMatchObject([{ studentId: id, automaticFailed: true }])
    }
    expect(await saved(tryAgain(asAdmin(s.admin), { studentId: id }))).toBeNull()
    expect(await membershipsOf(id)).toEqual(done)
    if (!cut) break
    student = await newStudent()
  }
  // The connection was cut in each of the three transactions
  for (const count of Object.values(seen)) expect(count).toBeGreaterThan(0)
}, 120_000)
