import { beforeAll, expect, it } from 'vitest'
import { db } from '@/lib/db'
import { countFollowUp, makeupRequests, makeupStudents } from '@/lib/db/queries/exam-pages'
import { blocksOf } from '../setup/query-work'
import { ownerDb } from '../setup/owner-db'
import { newExam, newRequest, published, school, T, type School } from './world'

// 3,000 students of earlier years with released grades and decided requests. A page must not read all of them to show one
// exam or twenty requests. It counts blocks and not milliseconds, so a busy computer changes nothing

const NOW = T('12-28T09:00')
const OLD = 3000
let s: School
let admin: { id: string; role: 'ADMIN' }
let waiting: string

beforeAll(async () => {
  s = await school(3)
  admin = { id: s.admin, role: 'ADMIN' }
  await published(s, 1)
  waiting = await newRequest(s, s.students[0])

  // In the same year, because that needs no other one. Only the amounts matter
  const old = await school(0)
  await db.$executeRaw`
    INSERT INTO users (id, full_name, phone_number, id_number_hmac, id_number_last4, role, updated_at)
    SELECT gen_random_uuid(), 'old ' || g, '0599000000', 'old' || g, '0000', 'STUDENT', now() FROM generate_series(1, ${OLD}::int) g`
  await db.$executeRaw`
    WITH u AS (SELECT id FROM users WHERE id_number_hmac LIKE 'old%'),
    a AS (INSERT INTO student_actions (id, student_id, created_at) SELECT gen_random_uuid(), id, now() FROM u RETURNING id, student_id),
    m AS (
      INSERT INTO class_memberships (id, student_id, class_id, kind, started_on, start_action_id, opened_at, updated_at)
      SELECT gen_random_uuid(), student_id, ${old.classId}::uuid, 'MAIN', '2026-09-01', id, now(), now() FROM a RETURNING id, student_id, start_action_id
    ),
    n AS (
      INSERT INTO enrollments (id, student_id, membership_id, offering_id, counted_study_year, counted_year_source, started_on, start_action_id, updated_at)
      SELECT gen_random_uuid(), student_id, id, ${old.offeringId}::uuid, 1, 'CLASS', '2026-09-01', start_action_id, now() FROM m RETURNING id
    )
    INSERT INTO grade_releases (id, enrollment_id, released_at, released_by_id) SELECT gen_random_uuid(), id, now(), ${s.admin}::uuid FROM n`
  await db.$executeRaw`
    INSERT INTO makeup_requests (id, exam_id, student_id, reason, decision, decided_at, decided_by_id, created_at, updated_at)
    SELECT gen_random_uuid(), ${old.midterm}::uuid, id, 'x', 'REJECTED', now() - random() * interval '900 days', ${s.admin}::uuid, now(), now()
    FROM users WHERE id_number_hmac LIKE 'old%'`
  for (let i = 0; i < 30; i++) await newExam(s.offeringId, { type: 'ADDITIONAL', startsAt: T('10-01T09:00') })
  await ownerDb.$executeRaw`ANALYZE`
}, 60_000)

it('the students of one exam are found without a look at every account', async () => {
  expect(await makeupStudents(db, admin, s.midterm, NOW)).toHaveLength(3)
  expect(await blocksOf((tx) => makeupStudents(tx, admin, s.midterm, NOW))).toBeLessThan(500)
})

it('a page of requests looks up only its own students', async () => {
  const { rows, total } = await makeupRequests(db, admin, 1)
  expect([rows[0].id, rows.length, total]).toEqual([waiting, 20, OLD + 1])
  const decided = await db.makeupRequest.findMany({
    where: { decision: { not: null } }, orderBy: [{ decidedAt: 'desc' }, { createdAt: 'asc' }, { id: 'asc' }], take: 19, select: { id: true },
  })
  expect(rows.slice(1).map(({ id }) => id)).toEqual(decided.map(({ id }) => id))
  expect(await blocksOf((tx) => makeupRequests(tx, admin, 1))).toBeLessThan(2000)
})

it('the exams that need follow-up are the drafts of offerings with a student without a final grade', async () => {
  // The two exams of the old offering have only released students. The final of the new one is a draft without a date
  expect(await countFollowUp(db, admin, NOW)).toBe(31)
})
