import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  cancelRecitation, changeRecitation, markAddedByMistake, recordRecitation, setNextClass, withdrawYearResult,
} from '@/lib/academics/placing'
import { runChange, type ChangeContext } from '@/lib/academics/change'
import { placeAfter, resultWarnings } from '@/lib/academics/later-specs'
import { recordYearResultIn } from '@/lib/academics/year-results'
import { deactivateAccount, reactivateAccount } from '@/lib/accounts'
import { db } from '@/lib/db'
import {
  at, codes, confirm, enrollmentsOf, entriesOf, klass, member, membershipsOf, passed, saved, unchanged, user, year,
  type TestClass,
} from './world'

// What spec 8 (grades) uses of this spec: the operations inside its own change, and the calls after a change

vi.mock('@/lib/academics/later-specs', () => ({
  placeAfter: vi.fn(async () => {}),
  resultWarnings: vi.fn(async () => []),
}))

const START = '2030-09-01'
const NOVEMBER = '2030-11-10' // In the middle of semester 1
const JULY = '2031-07-05'
const [FIQH, HADITH] = ['فقه@1', 'حديث@2']

let admin: string
let [thisYear, nextYear] = ['', '']
let c: TestClass
beforeAll(async () => {
  admin = await user('ADMIN')
  thisYear = await year(2030)
  nextYear = await year(2031)
})
beforeEach(async () => {
  c = await klass(thisYear, 1, [FIQH, HADITH])
  vi.clearAllMocks()
  vi.mocked(resultWarnings).mockImplementation(async (_c, memberships) => memberships.map(() => []))
})

type Result = 'PASSED' | 'STAYED' | null
const settle = (ctx: ChangeContext, id: string, result: Result, confirmed: string[] = []) =>
  runChange(ctx, (change) =>
    recordYearResultIn(change, result ? { memberships: [{ id }], result, confirmed } : { memberships: [{ id }], result, confirmed })
  )
const automatic = (id: string, result: Result, today = NOVEMBER) => settle(at('automatic', today), id, result)
const single = async () => {
  const s = await user('STUDENT')
  return { s, ...(await member(s, c, c.all, START, { kind: 'SUBJECT_ONLY', source: 'ADMIN' })) }
}
const main = async (target = c) => {
  const s = await user('STUDENT')
  return { s, ...(await member(s, target, target.all, START)) }
}
const actionsOf = (studentId: string) => db.studentAction.count({ where: { studentId } })

describe('an automatic result of single subjects', () => {
  it('is saved while subjects are active. By admin it is refused', async () => {
    const { s, id } = await single()
    expect(codes(await unchanged(() => settle(at(admin, NOVEMBER), id, 'PASSED')))).toBe('academics.staleData')
    const before = await enrollmentsOf(s)
    const { data, entries } = await entriesOf(() => automatic(id, 'PASSED'))
    expect(codes(data)).toBe('saved')
    expect(entries).toEqual([
      {
        userId: null, action: 'year_result_recorded',
        details: {
          actionId: expect.any(String), studentId: s, classId: c.id, membershipId: id, old: null, new: 'PASSED',
          warnings: [], automatic: true,
        },
      },
    ])
    expect(await enrollmentsOf(s)).toEqual(before)
    expect(await unchanged(() => automatic(id, 'PASSED'))).toEqual({ success: true, data: null })
  })

  it('changes with a later main class. The result of a main class stops with W17', async () => {
    const [a, b] = [await single(), await main()]
    for (const { s, id } of [a, b]) {
      expect(codes(await automatic(id, 'PASSED'))).toBe('saved')
      const next = await klass(nextYear, 2, ['نحو@1'])
      await member(s, next, next.all, '2031-09-01')
    }
    expect(codes(await automatic(a.id, 'STAYED', '2031-09-05'))).toBe('saved')
    expect(codes(await unchanged(() => automatic(b.id, 'STAYED', '2031-09-05')))).toBe('W17')
    // Admin sees W17 for both
    await confirm('W17', (confirmed) => settle(at(admin, '2031-09-05'), a.id, 'PASSED', confirmed))
  })

  it('is withdrawn without W9, also of a deactivated student. Admin sees W9', async () => {
    const { s, id } = await single()
    await saved(automatic(id, 'PASSED'))
    const row = () => db.classMembership.findUniqueOrThrow({ where: { id } })
    const before = await row()
    await db.user.update({ where: { id: s }, data: { deactivatedAt: new Date() } })
    const byAdmin = await unchanged(() => withdrawYearResult(at(admin, NOVEMBER), { membershipId: id, confirmed: [] }))
    expect(codes(byAdmin)).toBe('W9')

    const { data, entries } = await entriesOf(() => automatic(id, null))
    expect(codes(data)).toBe('saved')
    expect(entries).toMatchObject([{ userId: null, action: 'year_result_withdrawn', details: { old: 'PASSED', automatic: true } }])
    const cleared = { result: null, resultAt: null, resultActionId: null, updatedAt: expect.any(Date) }
    expect(await row()).toEqual({ ...before, ...cleared })
    expect(await unchanged(() => automatic(id, null))).toEqual({ success: true, data: null })
  })

  it('is not withdrawn when admin opened the same class again, and never for a mistake', async () => {
    const { s, id } = await single()
    await saved(automatic(id, 'PASSED'))
    await member(s, c, [], NOVEMBER, { kind: 'SUBJECT_ONLY' })
    expect(codes(await unchanged(() => automatic(id, null)))).toBe('academics.staleData')
    const mistake = await single()
    await saved(markAddedByMistake(at(admin, NOVEMBER), { membershipId: mistake.id, confirmed: [] }))
    expect(codes(await unchanged(() => automatic(mistake.id, 'PASSED')))).toBe('academics.staleData')
  })
})

it('the withdrawal of a main class inside an open change is the same as from the page', async () => {
  const { s, id } = await main()
  await passed(s, id)
  expect(codes(await settle(at(admin, JULY), id, null))).toBe('saved')
  expect(await membershipsOf(s)).toEqual([`${c.name} MAIN ${START}`])
  await passed(s, id)
  await db.user.update({ where: { id: s }, data: { deactivatedAt: new Date() } })
  expect(codes(await unchanged(() => automatic(id, null, JULY)))).toBe('W9')
})

it('admin sees the warnings of a later spec too, in one group. An automatic change does not ask for them', async () => {
  const [a, b] = [await main(), await main()]
  vi.mocked(resultWarnings).mockResolvedValue([[{ code: 'W15', params: { studyYear: 2 } }]]) // Any other code
  const { entries } = await entriesOf(() =>
    confirm('W13 W15', (confirmed) => settle(at(admin, NOVEMBER), a.id, 'STAYED', confirmed))
  )
  expect(entries).toMatchObject([{ details: { warnings: [{ code: 'W13' }, { code: 'W15' }] } }])
  expect(vi.mocked(resultWarnings).mock.lastCall?.slice(1)).toMatchObject([[{ student: { id: a.s }, membership: { id: a.id } }], 'STAYED'])
  expect(codes(await automatic(b.id, 'PASSED'))).toBe('saved')
})

describe('afterCommit', () => {
  it('runs in order after the commit. An error in there changes neither the answer nor the change', async () => {
    const { s, id } = await main()
    const before = await actionsOf(s)
    const seen: unknown[] = []
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const outcome = await runChange(at(admin, JULY), async (change) => {
      change.afterCommit.push(
        async () => void seen.push(await actionsOf(s)), // Another connection, so it sees only what is committed
        async () => {
          throw Object.assign(new Error('0599123456'), { code: 'P2034' }) // As a deadlock
        },
        async () => void seen.push('last')
      )
      const answer = await recordYearResultIn(change, { memberships: [{ id }], result: 'PASSED', confirmed: [] })
      seen.push('work')
      return answer
    })
    expect(outcome).toEqual({ success: true, data: null })
    expect(seen).toEqual(['work', before + 1, 'last'])
    expect(await membershipsOf(s)).toEqual([`${c.name} MAIN ${START} PASSED`])
    expect(log).toHaveBeenCalledOnce()
    expect(JSON.stringify(log.mock.calls)).not.toContain('0599123456')
    log.mockRestore()
  })

  it('runs once after a lost deadlock, and never after a refused change', async () => {
    const after = vi.fn(async () => {})
    let tries = 0
    await saved(
      runChange(at(admin, JULY), async (change) => {
        change.afterCommit.push(after)
        tries += 1
        if (tries < 3) await change.tx.$executeRaw`DO $$ BEGIN RAISE EXCEPTION 'x' USING ERRCODE = '40P01'; END $$`
        return { success: true, data: null }
      })
    )
    expect([tries, after.mock.calls.length]).toEqual([3, 1])
    await runChange(at(admin, JULY), async (change) => {
      change.afterCommit.push(after)
      return { success: false, error: 'academics.staleData' }
    })
    expect(after).toHaveBeenCalledOnce()
  })
})

describe('placeAfter', () => {
  const students = () => vi.mocked(placeAfter).mock.calls.map(([, ids]) => ids)

  it('is called when the year 3 recitation in use is passed', async () => {
    const s = await user('STUDENT')
    const [first, second, third] = [1, 2, 3].map(() => crypto.randomUUID())
    const record = (id: string, result: 'PASSED' | 'NOT_PASSED', recitedOn: string) =>
      saved(recordRecitation(at(admin, JULY), { id, studentId: s, result, recitedOn }))
    await record(first, 'NOT_PASSED', '2031-07-01')
    await record(second, 'PASSED', '2031-06-01') // An older one: not in use
    expect(students()).toEqual([])
    await record(third, 'NOT_PASSED', '2031-07-02')
    await saved(changeRecitation(at(admin, JULY), { id: third, result: 'PASSED', recitedOn: '2031-07-02' }))
    expect(students()).toEqual([[s]])
    await saved(cancelRecitation(at(admin, JULY), { id: third }))
    expect(students()).toEqual([[s]])
    await saved(cancelRecitation(at(admin, JULY), { id: first })) // Now the one from June is in use
    expect(students()).toEqual([[s], [s]])
  })

  it('is called with the students who passed and wait when their class gets a next class', async () => {
    const [waits, stayed, moved, open, mistake] = [await main(), await main(), await main(), await main(), await main()]
    for (const { s, id } of [waits, stayed, moved, mistake]) await passed(s, id)
    await db.classMembership.update({ where: { id: stayed.id }, data: { result: 'STAYED' } })
    const next = await klass(nextYear, 2, [])
    await member(moved.s, next, [], '2031-09-01')
    await saved(markAddedByMistake(at(admin, JULY), { membershipId: mistake.id, confirmed: [] }))
    // A later class that was a mistake does not count
    const wrong = await member(waits.s, next, [], '2031-09-01')
    await saved(markAddedByMistake(at(admin, '2031-09-02'), { membershipId: wrong.id, confirmed: [] }))

    await saved(setNextClass(at(admin, JULY), { id: c.id, nextClassId: next.id }))
    expect(students()).toEqual([[waits.s]])
    expect(open.s).not.toBe(waits.s)
    await saved(setNextClass(at(admin, JULY), { id: c.id, nextClassId: next.id })) // Nothing changed
    await saved(setNextClass(at(admin, JULY), { id: c.id, nextClassId: null }))
    expect(placeAfter).toHaveBeenCalledOnce()
  })

  it('is called when the account of a student is active again. Its work runs after the commit', async () => {
    const [s, teacher] = [await user('STUDENT'), await user('TEACHER')]
    const by = { id: admin, ipAddress: null }
    const seen: unknown[] = []
    vi.mocked(placeAfter).mockImplementationOnce(async (change, ids) => {
      change.afterCommit.push(async () => {
        // A change of the academic structure while the account is not locked any more
        const active = () => db.user.count({ where: { id: { in: ids }, deactivatedAt: null } })
        await saved(runChange({ actor: 'automatic', ipAddress: null, clock: change.clock }, async () => ({ success: true, data: null })))
        seen.push(await active())
        throw new Error('the answer stays')
      })
    })
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    for (const id of [s, teacher]) {
      expect(await deactivateAccount(by, id)).toEqual({ success: true, data: null })
      expect(await reactivateAccount(by, id)).toEqual({ success: true, data: null })
      expect(await reactivateAccount(by, id)).toEqual({ success: true, data: null }) // Active already
    }
    expect(students()).toEqual([[s]])
    expect(seen).toEqual([1])
    expect(log).toHaveBeenCalledOnce()
    log.mockRestore()
  })
})
