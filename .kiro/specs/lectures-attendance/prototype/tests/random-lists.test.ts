import { expect, it } from 'vitest'
import { db } from '@/lib/db'
import { addStudents, transferStudent } from '@/lib/academics/main-membership'
import { endMembership, markAddedByMistake, recordYearResult, undoMembership } from '@/lib/academics/corrections'
import { enrollInSubject } from '@/lib/academics/single-subjects'
import { endEnrollment, undoEnrollment } from '@/lib/academics/single-endings'
import { enrollmentStatus, isOpen } from '@/lib/academics/rules'
import { loadStudents } from '@/lib/academics/state'
import type { Outcome } from '@/lib/academics/change'
import { checkList } from './reference'
import { lecture } from './lecture-world'
import { at, klass, rows, user, year } from './world'

// A fixed seed, so a failure can be repeated
const generator = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const day = (n: number) => new Date(Date.parse('2030-09-01') + n * 86400000).toISOString().slice(0, 10)
const counting = async (s: string) => (await rows(s)).filter((r) => / counts/.test(r))
const load = async (id: string) => (await loadStudents(db, [id])).get(id)!

it.each(Array.from({ length: Number(process.env.SEEDS ?? 4) }, (_, i) => i + 1))('random actions with late dates, seed %i', { timeout: 120000 }, async (seed) => {
  const random = generator(seed), pick = <T>(list: T[]) => list[Math.floor(random() * list.length)]
  const admin = await user('ADMIN'), y = seed === 1 ? await year(2030) : (await db.academicYear.findFirstOrThrow()).id
  const a = await klass(y, 1, ['فقه@1', 'تفسير@1', 'حديث@2', 'عقيدة@2'])
  const b = await klass(y, 1, ['فقه@1', 'تفسير@1', 'نحو@1', 'حديث@2'], { 'فقه@1': a.o['فقه@1'], 'حديث@2': a.o['حديث@2'] })
  const c = await klass(y, 2, ['تفسير@2', 'نحو@1', 'سيرة@2'], { 'نحو@1': b.o['نحو@1'] })
  const all = [a, b, c]
  const seen: Record<string, number> = {}
  let rowsChecked = 0
  await db.$executeRaw`UPDATE lectures SET offering_id = offering_id`
  const lectures = []
  for (const o of new Set(all.flatMap((k) => k.all))) for (let d = 3; d < 300; d += 23) lectures.push(await lecture(o, `${day(d)} 10:00-11:00`))
  for (let round = 0; round < 12; round++) {
    const s = await user('STUDENT')
    let now = Math.floor(random() * 60)
    for (let step = 0; step < 14; step++) {
      now += Math.floor(random() * 40)
      if (now > 301) break
      const past = () => day(Math.max(0, now - (random() < 0.5 ? 0 : Math.floor(random() * 120))))
      const run = async (f: (confirmed: string[]) => Promise<Outcome<unknown>>) => {
        const first = await f([])
        return !first.success && 'warnings' in first ? f(first.warnings.map((g) => g.fingerprint)) : first
      }
      const state = await load(s), before = await counting(s)
      const open = state.memberships.find((m) => m.kind === 'MAIN' && isOpen(m))
      const m = pick(state.memberships), e = pick(state.enrollments), k = pick(all)
      const ctx = at(admin, day(now)), chosen = k.all.filter(() => random() < 0.6), date = past()
      const one = pick(k.all), result = pick(['PASSED', 'STAYED'] as const)
      const name = pick(['add', 'transfer', 'transfer', 'leave', 'mistake', 'undo', 'result', 'single', 'end', 'undoOne'])
      let r: Outcome<unknown> | null = null, undo: string | null = null
      if (name === 'add') r = await run((confirmed) => addStudents(ctx, { classId: k.id, studentIds: [s], offeringIds: chosen, startedOn: date, confirmed }))
      if (name === 'transfer' && open) { undo = open.id; r = await run((confirmed) => transferStudent(ctx, { membershipId: open.id, classId: k.id, offeringIds: chosen, date, confirmed })) }
      if (name === 'leave' && m) { undo = m.id; r = await endMembership(ctx, { membershipId: m.id, kind: 'LEFT', reason: 'x', endedOn: date }) }
      if (name === 'mistake' && m) { undo = m.id; r = await run((confirmed) => markAddedByMistake(ctx, { membershipId: m.id, confirmed })) }
      if (name === 'undo' && m) r = await run((confirmed) => undoMembership(ctx, { membershipId: m.id, confirmed }))
      if (name === 'result' && m && random() < 0.3) r = await run((confirmed) => recordYearResult(ctx, { membershipId: m.id, result, confirmed }))
      if (name === 'single') r = await run((confirmed) => enrollInSubject(ctx, { studentId: s, offeringId: one, classId: k.id, countedStudyYear: 1, confirmed }))
      if (name === 'end' && e) r = await run((confirmed) => endEnrollment(ctx, { enrollmentId: e.id, kind: 'LEFT', reason: 'x', endedOn: date, confirmed }))
      if (name === 'undoOne' && e) r = await run((confirmed) => undoEnrollment(ctx, { enrollmentId: e.id, confirmed }))
      if (!r) continue
      const key = `${name} ${r.success ? 'saved' : 'error' in r ? r.error : 'warnings'}`
      seen[key] = (seen[key] ?? 0) + 1

      if (random() < 0.4) { // Attendance through any enrollment of the student, on or off the list
        const x = await load(s), en = pick(x.enrollments)
        const l = en && pick(lectures.filter((q) => q.offeringId === en.offering.id))
        if (l) await db.attendance.upsert({
          where: { lectureId_studentId: { lectureId: l.id, studentId: s } }, update: { status: null },
          create: { lectureId: l.id, studentId: s, enrollmentId: en.id, membershipId: en.membershipId, status: 'PRESENT', createdAt: new Date(), updatedAt: new Date() },
        })
      }
      if (random() < 0.1) await db.user.update({ where: { id: s }, data: { deactivatedAt: random() < 0.5 ? new Date(Date.parse(day(now)) + 40000000) : null } })
      const check = async () => {
        rowsChecked += await checkList(s)
        const x = await load(s)
        expect(x.memberships.filter((q) => q.kind === 'MAIN' && isOpen(q)).length).toBeLessThanOrEqual(1)
        for (const q of x.enrollments) {
          const h = x.memberships.find((z) => z.id === q.membershipId)!
          const end = q.offering.year.semesterEnd[q.offering.semester]
          if (q.endedOn) continue
          expect(h.mistakeActionId).toBeNull()
          if (!isOpen(h)) expect(enrollmentStatus(x, q, day(now))).toBe('COMPLETED')
          // P1: what still counts in a class that ended was completed by the chosen day
          if (h.endedOn && end > h.endedOn) throw new Error(`${name}: ${q.offering.subject} counts in a class left on ${h.endedOn}`)
        }
      }
      await check()
      if (r.success && undo && random() < 0.6) {
        const u = await run((confirmed) => undoMembership(at(admin, day(now + 1)), { membershipId: undo, confirmed }))
        expect(u).toMatchObject({ success: true })
        expect(await counting(s)).toEqual(before)
        await check()
        seen[`${name}, then undone`] = (seen[`${name}, then undone`] ?? 0) + 1
      }
    }
  }
  console.log(seed, rowsChecked, seen)
})
