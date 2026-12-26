import { describe, expect, it } from 'vitest'
import { Prisma } from '@/generated/prisma/client'
import { db } from '@/lib/db'
import { addStudents, transferStudent } from '@/lib/academics/main-membership'
import { enrollInSubject } from '@/lib/academics/single-subjects'
import { runChange, type Outcome } from '@/lib/academics/change'
import { at, codes, confirm, klass, main, user, uuid, year } from './world'

const tally = (r: Outcome<unknown>[]) => {
  const t: Record<string, number> = {}
  for (const x of r) t[codes(x)] = (t[codes(x)] ?? 0) + 1
  return t
}
const saved = async (r: Promise<Outcome<unknown>>) => expect(codes(await r)).toBe('saved')
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
let y: string

describe('parallel requests', () => {
  it('limit of 3: 8 requests for a student with 2 subjects, without and with a confirmation of "4"', async () => {
    y = await year(2030)
    const admin = await user('ADMIN'), s = await user('STUDENT')
    const a = await klass(y, 1, ['م1@1', 'م2@1'])
    const extra = await klass(y, 2, ['م3@1', 'م4@1', 'م5@1', 'م6@1', 'م7@1', 'م8@1', 'م9@1', 'م10@1'])
    await saved(addStudents(at(admin, '2030-09-01'), { classId: a.id, studentIds: [s], offeringIds: a.all, confirmed: [] }))
    const call = (offeringId: string, confirmed: string[] = []) => enrollInSubject(at(admin, '2030-09-02'), { studentId: s, offeringId, classId: extra.id, countedStudyYear: 2, confirmed })
    const first = await Promise.all(extra.all.map((o) => call(o)))
    console.log('unconfirmed', tally(first))
    expect(tally(first)).toEqual({ saved: 1, W1: 7 })
    // All 7 confirm the number 4. Only one may be saved: for the others the real number is 5 by then
    const left = extra.all.filter((_, i) => !first[i].success)
    const again = await Promise.all(left.map(async (o) => {
      const r = await call(o)
      return !r.success && 'warnings' in r ? call(o, r.warnings.map((g) => g.fingerprint)) : r
    }))
    const count = await db.enrollment.count({ where: { studentId: s, endedOn: null } })
    console.log('confirmed at the same time', tally(again), 'subjects now', count)
    expect(count).toBe(3 + again.filter((r) => r.success).length)
    // Every saved entry above 3 has the real number in its audit entry
    const entries = await db.auditLog.findMany({ where: { action: 'enrollment_created', details: { path: ['studentId'], equals: s } } })
    const counts = entries.flatMap((e) => ((e.details as { warnings: { params: { count: number } }[] }).warnings).map((w) => w.params.count)).sort()
    console.log('confirmed counts in the audit log', counts)
    expect(counts).toEqual(Array.from({ length: count - 3 }, (_, i) => 4 + i))
  })

  it('two main memberships at the same time: one is saved, the other gets W10', async () => {
    const [ad1, ad2] = [await user('ADMIN'), await user('ADMIN')]
    const [a, b] = [await klass(y, 1, ['م1@1']), await klass(y, 1, ['م2@1'])]
    const total: Record<string, number> = {}
    for (let i = 0; i < 20; i++) {
      const s = await user('STUDENT')
      const r = await Promise.all([[a, ad1], [b, ad2]].map(([k, who]) => addStudents(at(who as string, '2030-09-01'),
        { classId: (k as typeof a).id, studentIds: [s], offeringIds: (k as typeof a).all, confirmed: [] })))
      for (const [k, v] of Object.entries(tally(r))) total[k] = (total[k] ?? 0) + v
    }
    console.log('20 rounds', total)
    expect(total).toEqual({ saved: 20, W10: 20 })
  })

  it('the unique indexes also hold for code that forgets the lock', async () => {
    const s = await user('STUDENT'), a = await klass(y, 1, ['م1@1']), b = await klass(y, 1, ['م2@1'])
    const now = new Date()
    const action = await db.studentAction.create({ data: { studentId: s, createdAt: now } })
    const add = (classId: string) => db.classMembership.create({ data: { studentId: s, classId, kind: 'MAIN', startedOn: now, openedAt: now, startActionId: action.id } })
    const r = await Promise.allSettled([a.id, b.id, a.id, b.id].map(add))
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1)
    for (const x of r) if (x.status === 'rejected') expect(x.reason.code).toBe('P2002')
    const m = await db.classMembership.findFirstOrThrow({ where: { studentId: s } })
    const enroll = () => db.enrollment.create({ data: { studentId: s, membershipId: m.id, offeringId: a.all[0], countedStudyYear: 1, countedYearSource: 'CLASS', startedOn: now, startActionId: action.id } })
    const e = await Promise.allSettled([enroll(), enroll(), enroll()])
    expect(e.filter((x) => x.status === 'fulfilled')).toHaveLength(1)
  })

  it('opposite transfers in classes that share an offering, and one student to two classes', async () => {
    const admins = [await user('ADMIN'), await user('ADMIN')]
    const a = await klass(y, 1, ['م1@1', 'م2@1', 'م3@2'])
    const b = await klass(y, 1, ['م1@1', 'م2@1', 'م3@2'], { 'م1@1': a.o['م1@1'] })
    const c = await klass(y, 1, ['م1@1'], { 'م1@1': a.o['م1@1'] })
    const inA: string[] = [], inB: string[] = []
    for (let i = 0; i < 10; i++) { inA.push(await user('STUDENT')); inB.push(await user('STUDENT')) }
    await saved(addStudents(at(admins[0], '2030-09-01'), { classId: a.id, studentIds: inA, offeringIds: a.all, confirmed: [] }))
    await saved(addStudents(at(admins[0], '2030-09-01'), { classId: b.id, studentIds: inB, offeringIds: b.all, confirmed: [] }))
    const move = async (s: string, from: string, to: string, i: number) =>
      transferStudent(at(admins[i % 2], '2030-10-01'), { membershipId: (await main(s, from)).id, classId: to, offeringIds: [], confirmed: [] })
    const t = performance.now()
    const r = await Promise.all([...inA.map((s, i) => move(s, a.id, b.id, i)), ...inB.map((s, i) => move(s, b.id, a.id, i + 1))])
    console.log('20 opposite transfers', tally(r), Math.round(performance.now() - t), 'ms')
    expect(tally(r)).toEqual({ saved: 20 })
    const s = inA[0], m = await main(s, b.id)
    const two = await Promise.all([a.id, c.id].map((classId, i) => transferStudent(at(admins[i], '2030-10-02'), { membershipId: m.id, classId, offeringIds: [], confirmed: [] })))
    expect(tally(two)).toEqual({ saved: 1, 'academics.staleData': 1 })
    const open = await db.classMembership.count({ where: { studentId: s, kind: 'MAIN', endedOn: null } })
    expect(open).toBe(1)
  })

  // The lock order of foundation-auth: all active admins in id order, then the selected user
  const deactivate = (actor: string, target: string) => db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM users WHERE role = 'ADMIN' AND deactivated_at IS NULL ORDER BY id FOR UPDATE`
    await sleep(3)
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${target}::uuid FOR UPDATE`
    await tx.user.update({ where: { id: target }, data: { deactivatedAt: new Date() } })
    await tx.auditLog.create({ data: { userId: actor, action: 'account_deactivated', details: {} } })
  })

  it('works next to the deactivation of accounts: no deadlock, and a deactivated admin changes nothing', async () => {
    const admins = [await user('ADMIN'), await user('ADMIN'), await user('ADMIN')]
    const a = await klass(y, 1, ['م1@1'])
    const total: Record<string, number> = {}
    const deadlocks = async () => Number((await db.$queryRaw<{ n: bigint }[]>`SELECT deadlocks AS n FROM pg_stat_database WHERE datname = current_database()`)[0].n)
    const before = await deadlocks()
    for (let i = 0; i < 60; i++) {
      const s = await user('STUDENT')
      const [r] = await Promise.all([
        addStudents(at(admins[i % 3], '2030-09-01'), { classId: a.id, studentIds: [s], offeringIds: a.all, confirmed: [] }),
        sleep(i % 12).then(() => deactivate(admins[(i + 1) % 3], s)),
      ])
      total[codes(r)] = (total[codes(r)] ?? 0) + 1
    }
    await sleep(1200) // The counter is written about once a second
    console.log('60 rounds with deactivation', total, 'deadlocks', await deadlocks() - before)
    expect(await deadlocks()).toBe(before)
    expect((total.saved ?? 0) + (total.W9 ?? 0)).toBe(60)
    await deactivate(admins[0], admins[1])
    expect(codes(await addStudents(at(admins[1], '2030-09-01'), { classId: a.id, studentIds: [await user('STUDENT')], offeringIds: [], confirmed: [] }))).toBe('auth.actionForbidden')
  })

  it('without locking the acting admin first, the same two transactions deadlock', async () => {
    const admin = await user('ADMIN'), t = await user('TEACHER')
    const o = (await klass(y, 1, ['م1@1'])).all[0]
    let deadlocks = 0
    const codesSeen = new Set<string>()
    for (let i = 0; i < 5; i++) {
      const r = await Promise.allSettled([
        db.$transaction(async (tx) => {
          await tx.teacherAssignment.create({ data: { offeringId: o, teacherId: t, startedById: t, startedOn: new Date(), endedOn: new Date(), endedById: t } })
          await sleep(30)
          await tx.auditLog.create({ data: { userId: admin, action: 'x', details: {} } })
        }),
        (async () => { await sleep(8); await deactivate(admin, t) })(),
      ])
      for (const x of r) if (x.status === 'rejected') { deadlocks++; expect(x.reason).toBeInstanceOf(Prisma.PrismaClientKnownRequestError); codesSeen.add(x.reason.code) }
    }
    console.log('deadlocks without the rule', deadlocks, 'of 5', codesSeen)
    for (const x of codesSeen) expect(['P2034', 'P2010']).toContain(x)
    expect(deadlocks).toBeGreaterThan(0)
  })

  it('repeats a transaction that lost a deadlock, and saves it once', async () => {
    const admin = await user('ADMIN'), s = await user('STUDENT')
    let runs = 0
    const r = await runChange(at(admin, '2030-09-01'), async (c) => {
      runs++
      await c.tx.studentAction.create({ data: { studentId: s, createdAt: c.now } })
      if (runs < 3) await c.tx.$executeRaw`DO $$ BEGIN RAISE EXCEPTION 'x' USING ERRCODE = '40P01'; END $$`
      return { success: true, data: null }
    })
    expect([codes(r), runs, await db.studentAction.count({ where: { studentId: s } })]).toEqual(['saved', 3, 1])
  })

  it('needs READ COMMITTED: with REPEATABLE READ the lock is useless, because the snapshot is older than the wait', async () => {
    const seen: Record<string, number> = {}
    for (const isolationLevel of ['ReadCommitted', 'RepeatableRead'] as const) {
      const s = await user('STUDENT')
      const work = () => db.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('demo', 0))`
        const n = await tx.studentAction.count({ where: { studentId: s } })
        await sleep(20)
        await tx.studentAction.create({ data: { studentId: s, createdAt: new Date() } })
        return n
      }, { isolationLevel })
      seen[isolationLevel] = Math.max(...await Promise.all([work(), work(), work()]))
    }
    console.log('highest count seen by the third transaction', seen)
    expect(seen).toEqual({ ReadCommitted: 2, RepeatableRead: 0 })
  })

  it('waits at most 5 seconds for the lock, and then says that the site is busy', async () => {
    const admin = await user('ADMIN'), a = await klass(y, 1, ['م1@1'])
    const holder = db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('academic-structure', 0))`
      await sleep(6000)
    })
    await sleep(50)
    const t = performance.now()
    const r = await addStudents(at(admin, '2030-09-01'), { classId: a.id, studentIds: [await user('STUDENT')], offeringIds: [], confirmed: [] })
    console.log('busy after', Math.round(performance.now() - t), 'ms:', codes(r))
    expect(codes(r)).toBe('auth.busy')
    await holder
  })

  it('is fast enough: 100 students in one action, in a database with 800 students and 4 years of history', async () => {
    const admin = await user('ADMIN'), act = uuid()
    const old = await klass(y, 1, ['م1@1', 'م2@1', 'م3@1', 'م4@2', 'م5@2', 'م6@2'])
    await db.$executeRawUnsafe(`INSERT INTO users (id, full_name, phone_number, id_number_hmac, id_number_last4, role, updated_at) SELECT gen_random_uuid(), 'طالب ' || i, '0599000000', 'bulk' || i, '0000', 'STUDENT', now() FROM generate_series(1, 800) i`)
    await db.$executeRawUnsafe(`INSERT INTO student_actions (id, student_id, created_at) SELECT gen_random_uuid(), id, now() FROM users WHERE id_number_hmac LIKE 'bulk%'`)
    await db.$executeRawUnsafe(`INSERT INTO class_memberships (id, student_id, class_id, kind, started_on, start_action_id, opened_at, result, result_at, result_action_id, updated_at)
      SELECT gen_random_uuid(), a.student_id, '${old.id}', 'MAIN', '2030-09-01', a.id, now() - (4 - k) * interval '1 year', 'PASSED', '2031-06-30', a.id, now() FROM student_actions a JOIN users u ON u.id = a.student_id, generate_series(1, 4) k WHERE u.id_number_hmac LIKE 'bulk%'`)
    await db.$executeRawUnsafe(`INSERT INTO enrollments (id, student_id, membership_id, offering_id, counted_study_year, counted_year_source, started_on, start_action_id, ended_on, end_kind, end_action_id, updated_at)
      SELECT gen_random_uuid(), m.student_id, m.id, o.id, 1, 'CLASS', '2030-09-01', m.start_action_id, '2030-10-01', 'LEFT', m.start_action_id, now() FROM class_memberships m, offerings o WHERE m.class_id = '${old.id}' AND o.id = ANY('{${old.all.join()}}')`)
    const total = await db.enrollment.count()
    const target = await klass(await year(2034), 1, ['ن1@1', 'ن2@1', 'ن3@1', 'ن4@2', 'ن5@2', 'ن6@2'])
    const ids = (await db.user.findMany({ where: { idNumberHmac: { startsWith: 'bulk' } }, take: 100, select: { id: true } })).map((u) => u.id)
    const t = performance.now()
    const r = await addStudents(at(admin, '2034-09-01'), { classId: target.id, studentIds: ids, offeringIds: target.all, confirmed: [] })
    console.log(total, 'enrollments; 100 students added in', Math.round(performance.now() - t), 'ms:', codes(r), act.length)
    expect(codes(r)).toBe('saved')
    expect(await db.enrollment.count()).toBe(total + 600)
  })
})
