import { clearCookies, redirectOf } from '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { saveIntroAction } from '@/app/actions/exam-intro'
import { introOfAction, introSourcesAction } from '@/app/actions/exams'
import { db } from '@/lib/db'
import { findSecrets } from '../setup/no-secrets'
import { logIn, logInAs } from '../setup/log-in'
import { newExam, school, type School } from './world'

// The actions of the form of the questions before the exam. The form is shown on the exam page

let s: School
let other: School
const open = { id: null, type: 'OPEN' as const, text: 'هل أنت مستعد؟', boxes: [], required: true }

beforeAll(async () => {
  s = await school(0)
  other = await school(0)
})
beforeEach(async () => {
  clearCookies()
  await logInAs('ADMIN')
})

const rows = () => db.examIntroQuestion.findMany({ where: { examId: s.midterm }, orderBy: { position: 'asc' } })

describe('saving', () => {
  it('saves the list, and answers with the field of a wrong question', async () => {
    const box = { id: null, type: 'CHECKBOXES' as const, text: 'الشروط', boxes: ['  '], required: true }
    expect(await saveIntroAction({ examId: s.midterm, seen: [], questions: [open, box] })).toMatchObject({
      success: false, error: 'examIntro.boxRequired', field: '1',
    })
    expect(await rows()).toEqual([])
    const saved = await saveIntroAction({ examId: s.midterm, seen: [], questions: [open, { ...box, boxes: ['أوافق'] }] })
    expect(saved).toMatchObject({ success: true, data: { ids: (await rows()).map((row) => row.id) } })
    const many = Array.from({ length: 11 }, () => open)
    expect(await saveIntroAction({ examId: s.final, seen: [], questions: many })).toMatchObject({ error: 'examIntro.tooMany' })
  })

  it.each(['TEACHER', 'STUDENT'] as const)('is refused for a %s', async (role) => {
    if (role === 'TEACHER') await logIn(s.teacher)
    else await logInAs(role)
    const refused = { success: false, error: 'auth.actionForbidden' }
    expect(await saveIntroAction({ examId: s.midterm, seen: [], questions: [] })).toMatchObject(refused)
    expect(await introSourcesAction({ examId: s.midterm, allSubjects: true, page: 1 })).toMatchObject(refused)
    expect(await introOfAction({ examId: s.midterm })).toMatchObject(refused)
    expect((await rows()).length).toBe(2)
  })

  it('needs a login', async () => {
    clearCookies()
    expect(await redirectOf(() => saveIntroAction({ examId: s.midterm, seen: [], questions: [] }))).toBe('/login')
  })
})

describe('copying (16.5)', () => {
  it('offers the other exams of the subject, or of all subjects, and changes nothing', async () => {
    const demo = await newExam(s.offeringId, { name: 'تجريبي للنسخ' })
    const own = await introSourcesAction({ examId: demo, allSubjects: false, page: 1 })
    if (!own.success) throw new Error('no list')
    expect(own.data.rows.map((row) => row.id).sort()).toEqual([s.midterm, s.final].sort())
    const all = await introSourcesAction({ examId: demo, allSubjects: true, page: 1 })
    expect(all.success && all.data.rows.map((row) => row.id)).toContain(other.midterm)

    const before = await db.examIntroQuestion.findMany()
    const found = await introOfAction({ examId: s.midterm })
    expect(found).toMatchObject({ success: true, data: { questions: [{ text: open.text }, { boxes: ['أوافق'] }] } })
    expect(found.success && Object.keys(found.data.questions[0])).toEqual(['type', 'text', 'boxes', 'required'])
    expect(findSecrets(found)).toEqual([])
    expect(await db.examIntroQuestion.findMany()).toEqual(before)
  })

  it('answers a wrong ID as old data', async () => {
    for (const answer of [
      await introOfAction({ examId: randomUUID() }), await introOfAction({ examId: 'x' }),
      await introSourcesAction({ examId: randomUUID(), allSubjects: false, page: 1 }),
    ]) {
      expect(answer).toMatchObject({ success: false, error: 'academics.staleData' })
    }
  })
})
