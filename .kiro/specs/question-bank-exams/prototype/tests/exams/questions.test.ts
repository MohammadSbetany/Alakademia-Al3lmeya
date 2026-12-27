import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { db } from '@/lib/db'
import { createQuestion, editQuestion, loadVersion, setHidden } from '@/lib/question-bank/operations'
import { keepKeys } from '@/lib/question-bank/content'
import {
  addNewQuestion, addQuestions, cancelExam, copyQuestions, correctQuestion, createExam, moveQuestion, publishExam, refreshQuestion,
  removeQuestion, restoreExam, setPoints, unpublishExam, updateExam,
} from '@/lib/exams/operations'
import { giveMakeups, requestMakeup } from '@/lib/exams/makeups'
import { saveIntro } from '@/lib/exams/intro'
import { setAnswered } from '@/lib/exams/started'
import { as, attemptsTable, content, ok, published, question, result, running, school, settings, startExam, T, user, type School } from './world'

beforeAll(attemptsTable)
const NOW = T('11-01T08:00'), DURING = T('11-10T10:00')
const admin = (s: School, now = NOW) => as(s.admin, 'ADMIN', now)
const teacher = (s: School, now = NOW) => as(s.teacher, 'TEACHER', now)
const rows = (examId: string) => db.examQuestion.findMany({ where: { examId, state: 'IN' }, orderBy: { position: 'asc' } })
const actions = async (id: string) => (await db.auditLog.findMany({ orderBy: { createdAt: 'asc' } }))
  .filter((a) => JSON.stringify(a.details).includes(id)).map((a) => a.action)
const prints = (r: any): string[] => r.warnings.map((g: any) => g.fingerprint)

describe('exact text', () => {
  const texts = [
    'قَالَ ﷺ: «إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ» ٤٥ و 45', 'ٱلۡحَمۡدُ لِلَّهِ رَبِّ ٱلۡعَٰلَمِينَ ۝٢ ۞ ﴿الٓمٓ﴾ ۖ ۗ ۩',
    'سطر أول\n\n  سطر ثان\tبعد علامة  ومسافتان', 'شدة ثم فتحة \u0628\u0651\u064E، فتحة ثم شدة \u0628\u064E\u0651', 'e\u0301 é أ ا\u0654 ﻻ', 'ك\u200fتاب \u200e<b>x</b> & "y" \\ \' % _ $1 {a}', '😀 نص',
  ]
  it.each(texts)('%s', async (text) => {
    const s = await school(0)
    const id = await question(admin(s), s.subjectId, content(text, { options: texts.slice(0, 4).map((t) => `x ${t}`) }))
    const v = (await loadVersion(db, id))!
    expect(Buffer.from(v.text)).toEqual(Buffer.from(text))
    expect(v.options).toEqual(texts.slice(0, 4).map((t) => `x ${t}`))
  })
  it('refuses what PostgreSQL would change', async () => {
    const s = await school(0)
    for (const text of ['a\0b', 'a\ud800b']) {
      expect(result(await createQuestion(admin(s), { id: randomUUID(), subjectId: s.subjectId, content: content(text), addAnyway: false }))).toBe('academics.staleData')
    }
  })
})

describe('3.3 to 3.8', () => {
  it('errors, duplicates and similar questions', async () => {
    const s = await school(0)
    const make = async (c: any, addAnyway = false) => result(await createQuestion(teacher(s), { id: randomUUID(), subjectId: s.subjectId, content: c, addAnyway }))
    const c = content('ما حكم النية؟', { options: ['سنة', 'فرض', 'مكروهة', 'مباحة'] })
    expect(await make({ ...c, text: ' \u200f\n ' })).toBe('questionBank.textRequired')
    expect(await make({ ...c, options: ['سنة', '', 'a', 'b'] })).toBe('questionBank.optionsRequired')
    expect(await make({ ...c, correct: null })).toBe('questionBank.correctRequired')
    expect(await make({ ...c, options: ['سنة', ' سنة\u200f', 'a', 'b'] })).toBe('questionBank.equalOptions')
    expect(await make({ ...c, text: 'ا'.repeat(2001) })).toBe('questionBank.tooLong')
    expect(await make(c)).toBe('saved')
    expect(await make({ ...c, text: ' ما  حكم\u200f النية؟', options: ['مباحة', 'سنة', 'فرض ', 'مكروهة'], correct: 3 }, true)).toBe('duplicate')
    expect(await make({ ...c, text: 'مَا حُكمُ النِّية؟' })).toBe('similar')
    expect(await make({ ...c, text: 'مَا حُكمُ النِّية؟' }, true)).toBe('saved')
    expect(await make({ ...c, options: ['سُنة', 'فرض', 'مكروهة', 'مباحة'] })).toBe('similar') // 3.4: not the same options
  })
  it('the same form sent twice saves once', async () => {
    const s = await school(0), id = randomUUID(), c = content()
    const send = () => createQuestion(teacher(s), { id, subjectId: s.subjectId, content: c, addAnyway: false })
    expect((await Promise.all([send(), send(), send()])).map(result)).toEqual(['saved', 'saved', 'saved'])
    expect(await actions(id)).toEqual(['question_created'])
  })
  it('30 rounds: equal and similar questions in parallel', async () => {
    const s = await school(0)
    for (let i = 0; i < 30; i++) {
      const text = `سؤال متوازٍ ${i}`
      const all = await Promise.all([text, text, text, `${text}َ`].map((t) =>
        createQuestion(admin(s), { id: randomUUID(), subjectId: s.subjectId, content: content(t, { options: ['1', '2', '3', '4'] }), addAnyway: false })))
      expect(all.map(result).filter((x) => x === 'saved')).toHaveLength(1)
      expect(new Set(all.map(result).filter((x) => x !== 'saved')).size).toBeGreaterThan(0)
    }
  })
  it('two editors: the second one gets the version of the first', async () => {
    const s = await school(0), c = content(), id = await question(admin(s), s.subjectId, c)
    const edit = (who: any, text: string) => editQuestion(who, { id, seenVersion: 1, content: { ...c, text }, addAnyway: false })
    const all = await Promise.all([edit(admin(s), 'نص أول'), edit(teacher(s), 'نص ثان')])
    expect(all.map(result).sort()).toEqual(['changed', 'saved'])
    const lost = all.find((r) => !r.success) as any
    expect(lost.question.text).toBe(all[0].success ? 'نص أول' : 'نص ثان')
    expect(await db.questionVersion.count({ where: { questionId: id } })).toBe(2)
    expect(result(await edit(admin(s), lost.question.text))).toBe('saved') // Nothing new: no version (15.3)
    expect(await db.questionVersion.count({ where: { questionId: id } })).toBe(2)
  })
  it('versions and answer keys never change', async () => {
    const s = await school(0), id = await question(admin(s), s.subjectId)
    await expect(db.questionVersion.updateMany({ where: { questionId: id }, data: { text: 'x' } })).rejects.toThrow(/History/)
    await expect(db.answerKey.updateMany({ where: { questionId: id }, data: { correctKey: 1 } })).rejects.toThrow(/History/)
    await expect(db.question.deleteMany({ where: { id } })).rejects.toThrow(/History/)
  })
  it('hiding: admin every question, a teacher only own ones', async () => {
    const s = await school(0), a = await question(admin(s), s.subjectId), b = await question(teacher(s), s.subjectId), other = await user('TEACHER')
    expect(result(await setHidden(teacher(s), { id: a, hidden: true }))).toBe('auth.actionForbidden')
    expect(result(await setHidden(teacher(s), { id: b, hidden: true }))).toBe('saved')
    expect(result(await setHidden(as(other, 'TEACHER', NOW), { id: b, hidden: false }))).toBe('auth.actionForbidden')
    expect(result(await setHidden(as(other, 'TEACHER', NOW), { id: randomUUID(), hidden: false }))).toBe('auth.actionForbidden')
  })
})

it('keys follow the text of an option', () => {
  const old = { options: ['أ', 'ب', 'ج', 'د'], optionKeys: [3, 1, 4, 2] }
  expect(keepKeys(old, ['أ', 'ب', 'ج', 'د'])).toEqual([3, 1, 4, 2])
  expect(keepKeys(old, ['ج', 'ب', 'أ', 'د'])).toEqual([4, 1, 3, 2]) // Changed places
  expect(keepKeys(old, ['أ', 'ب', 'جديد', 'د'])).toEqual([3, 1, 4, 2]) // New text
  expect(keepKeys(old, ['ب', 'جديد', 'ج', 'د'])).toEqual([1, 3, 4, 2]) // One moved, one new
  expect(keepKeys(old, ['1', '2', '3', '4'])).toEqual([3, 1, 4, 2])
})

describe('exam and bank', () => {
  it('keeps the version, offers the new one, and never changes other exams', async () => {
    const s = await school(1), [q] = await published(s, 2)
    const demo = randomUUID()
    ok(await createExam(teacher(s), { id: demo, offeringId: s.offeringId, name: 'تجريبي', type: 'DEMO', percentage: null }))
    ok(await copyQuestions(teacher(s), { examId: demo, fromExamId: s.midterm, confirmed: [] }))
    const c = content('نص جديد')
    ok(await editQuestion(teacher(s), { id: q, seenVersion: 1, content: c, addAnyway: false }))
    expect((await rows(s.midterm)).map((r) => r.version)).toEqual([1, 1])
    const [row] = await rows(s.midterm)
    ok(await refreshQuestion(teacher(s), { examId: s.midterm, examQuestionId: row.id, seenVersion: 1 }))
    expect((await rows(s.midterm)).map((r) => r.version)).toEqual([2, 1])
    ok(await correctQuestion(teacher(s), { examId: s.midterm, examQuestionId: row.id, seenVersion: 2, content: { ...c, correct: 3 }, alsoInBank: false, addAnyway: false, confirmed: [] }))
    expect((await db.question.findUniqueOrThrow({ where: { id: q } })).version).toBe(3) // 8.10: before the start always both
    expect((await rows(demo)).map((r) => r.version)).toEqual([1, 1])
  })
  it('after the first start: teachers stop, admin corrects only the exam or both, keys stay', async () => {
    const s = await school(2), [q] = await published(s, 2), [row] = await rows(s.midterm)
    ok(await startExam(as(s.students[0], 'STUDENT', DURING), s.midterm))
    const old = (await loadVersion(db, q))!
    const input = { examId: s.midterm, examQuestionId: row.id, seenVersion: 1, addAnyway: false, alsoInBank: false,
      content: { text: old.text, options: [old.options[2], old.options[1], old.options[0], 'مصحح'], correct: 0, difficulty: 'MEDIUM' as const } }
    expect(result(await correctQuestion(teacher(s, DURING), { ...input, confirmed: [] }))).toBe('W28 admin only')
    const first = await correctQuestion(admin(s, DURING), { ...input, confirmed: [] })
    expect(result(first)).toBe('W28')
    expect(result(await correctQuestion(admin(s, DURING), { ...input, confirmed: prints(first) }))).toBe('saved')
    const v = (await loadVersion(db, q, 2))!
    const k = old.optionKeys
    expect([v.optionKeys, v.correctKey]).toEqual([[k[2], k[1], k[0], k[3]], k[2]])
    expect(await db.question.findUniqueOrThrow({ where: { id: q } })).toMatchObject({ version: 1, exactKey: (await db.questionVersion.findUniqueOrThrow({ where: { questionId_number: { questionId: q, number: 1 } } })).exactKey })
    expect((await rows(s.midterm))[0]).toMatchObject({ version: 2, textCorrectedAt: DURING })
    // Only the correct answer changes: no sign for students (exam-taking 8.5)
    const later = T('11-10T11:00')
    ok(await correctQuestion(admin(s, later), { ...input, seenVersion: 2, content: { ...input.content, correct: 1 }, alsoInBank: true, confirmed: prints(first) }))
    expect((await rows(s.midterm))[0]).toMatchObject({ version: 3, textCorrectedAt: DURING })
    expect((await db.question.findUniqueOrThrow({ where: { id: q } })).version).toBe(3)
    expect((await actions(s.midterm)).filter((a) => a === 'exam_corrected')).toHaveLength(2)
    expect((await db.exam.findUniqueOrThrow({ where: { id: s.midterm } })).correctedAt).toEqual(later)
  })
  it('removing and returning', async () => {
    const s = await school(1); await published(s, 2)
    const [a, b] = await rows(s.midterm)
    ok(await removeQuestion(teacher(s), { examId: s.midterm, examQuestionId: a.id, take: true, confirmed: [] }))
    expect(result(await removeQuestion(teacher(s), { examId: s.midterm, examQuestionId: b.id, take: true, confirmed: [] }))).toBe('exams.cannotPublish')
    ok(await addQuestions(teacher(s), { examId: s.midterm, questionIds: [a.questionId], confirmed: [] })) // The same row again
    expect((await rows(s.midterm)).map((r) => r.id)).toEqual([b.id, a.id])
    ok(await startExam(as(s.students[0], 'STUDENT', DURING), s.midterm))
    const w = await removeQuestion(admin(s, DURING), { examId: s.midterm, examQuestionId: a.id, take: true, confirmed: [] })
    ok(await removeQuestion(admin(s, DURING), { examId: s.midterm, examQuestionId: a.id, take: true, confirmed: prints(w) }))
    expect((await db.examQuestion.findUniqueOrThrow({ where: { id: a.id } })).state).toBe('REMOVED')
    ok(await removeQuestion(admin(s, DURING), { examId: s.midterm, examQuestionId: a.id, take: false, confirmed: prints(w) }))
    expect((await rows(s.midterm)).map((r) => r.id)).toEqual([b.id, a.id])
  })
  it('8.12: both changes stay, the same one does not', async () => {
    const s = await school(0), ids = [await question(admin(s), s.subjectId), await question(admin(s), s.subjectId), await question(admin(s), s.subjectId)]
    const add = (who: any, q: string[]) => addQuestions(who, { examId: s.midterm, questionIds: q, confirmed: [] })
    expect((await Promise.all([add(admin(s), [ids[0]]), add(teacher(s), [ids[1]]), add(teacher(s), [ids[1], ids[2]])])).map(result)).toEqual(['saved', 'saved', 'saved'])
    const [a, b, c] = await rows(s.midterm)
    expect(new Set([a, b, c].map((r) => r.position)).size).toBe(3)
    const points = (who: any, x: string) => setPoints(who, { examId: s.midterm, seen: { [a.id]: '1' }, points: x, confirmed: [] })
    expect((await Promise.all([points(admin(s), '2'), points(teacher(s), '3')])).map(result).sort()).toEqual(['academics.staleData', 'saved'])
    const move = (who: any, x: any, y: any) => moveQuestion(who, { examId: s.midterm, examQuestionId: x.id, neighbourId: y.id, confirmed: [] })
    expect((await Promise.all([move(admin(s), a, b), move(teacher(s), b, c)])).map(result).sort()).toEqual(['academics.staleData', 'saved'])
    const seen = await settings(s.midterm)
    const set = (who: any, x: any) => updateExam(who, { examId: s.midterm, seen, wanted: { ...seen, ...x }, confirmed: [] })
    expect((await Promise.all([set(admin(s), { durationMinutes: 60 }), set(teacher(s), { shuffleOptions: true })])).map(result)).toEqual(['saved', 'saved'])
    expect(result(await set(teacher(s), { durationMinutes: 50 }))).toBe('academics.staleData')
    expect(result(await set(teacher(s), { startsAt: T('11-10T09:00') }))).toBe('auth.actionForbidden') // 9.2
    expect(result(await set(admin(s), { startsAt: T('08-10T09:00') }))).toBe('W27')
  })
  it('8.5 writes the bank and the exam or nothing', async () => {
    const s = await school(0), id = randomUUID(), c = content()
    ok(await addNewQuestion(teacher(s), { examId: s.midterm, id, content: c, addAnyway: false, confirmed: [] }))
    expect(result(await addNewQuestion(teacher(s), { examId: s.midterm, id: randomUUID(), content: c, addAnyway: false, confirmed: [] }))).toBe('duplicate')
    expect((await rows(s.midterm)).map((r) => r.questionId)).toEqual([id])
  })
  it('not more than 200 questions', async () => {
    const s = await school(0), ids: string[] = []
    for (let i = 0; i < 201; i++) ids.push(await question(admin(s), s.subjectId))
    const add = (q: string[]) => addQuestions(admin(s), { examId: s.midterm, questionIds: q, confirmed: [] })
    expect((await Promise.all([add(ids.slice(0, 150)), add(ids.slice(100))])).map(result).sort()).toEqual(['exams.tooManyQuestions', 'saved'])
  })
})

describe('states, rights and warnings', () => {
  it('publishing, cancelling, restoring', async () => {
    const s = await school(1)
    expect(await publishExam(teacher(s), { examId: s.midterm })).toMatchObject({ error: 'exams.cannotPublish', params: { list: 'البداية والنهاية، المدة، الأسئلة' } })
    await published(s)
    expect(result(await cancelExam(teacher(s), { examId: s.midterm, confirmed: [] }))).toBe('auth.actionForbidden')
    ok(await startExam(as(s.students[0], 'STUDENT', DURING), s.midterm))
    expect(result(await unpublishExam(admin(s, DURING), { examId: s.midterm }))).toBe('exams.cannotUnpublish')
    const seen = await settings(s.midterm)
    expect(result(await updateExam(admin(s, DURING), { examId: s.midterm, seen, wanted: { ...seen, startsAt: T('11-10T11:00') }, confirmed: [] }))).toBe('exams.startInFuture')
    expect(result(await updateExam(admin(s, DURING), { examId: s.midterm, seen, wanted: { ...seen, durationMinutes: 90 }, confirmed: [] }))).toBe('W29')
    expect(result(await updateExam(teacher(s, DURING), { examId: s.midterm, seen, wanted: { ...seen, shuffleOptions: true }, confirmed: [] }))).toBe('W28 admin only')
    const w = await cancelExam(admin(s, DURING), { examId: s.midterm, confirmed: [] })
    ok(await cancelExam(admin(s, DURING), { examId: s.midterm, confirmed: prints(w) }))
    expect(result(await removeQuestion(admin(s, DURING), { examId: s.midterm, examQuestionId: randomUUID(), take: true, confirmed: [] }))).toBe('academics.staleData')
    ok(await restoreExam(admin(s, DURING), { examId: s.midterm }))
    expect((await db.exam.findUniqueOrThrow({ where: { id: s.midterm } })).publishedAt).toEqual(DURING)
  })
  it('names', async () => {
    const s = await school(0), make = (name: string) => createExam(admin(s), { id: randomUUID(), offeringId: s.offeringId, name, type: 'ADDITIONAL', percentage: '10' })
    expect((await Promise.all([make('شهر أول'), make(' شهر  أول ')])).map(result).sort()).toEqual(['exams.nameTaken', 'saved'])
    expect(result(await make('امتحان نهائي'))).toBe('exams.nameTaken')
    const e = await db.exam.findFirstOrThrow({ where: { offeringId: s.offeringId, name: 'شهر أول' } })
    ok(await cancelExam(admin(s), { examId: e.id, confirmed: [] }))
    expect(result(await make('شهر أول'))).toBe('saved')
    expect(result(await restoreExam(admin(s), { examId: e.id }))).toBe('exams.nameTaken')
  })
  it('makeup exams: errors, W32 to W34, W9, and the request is accepted', async () => {
    const s = await school(3); await published(s)
    const [a, b, c] = s.students, stranger = await user('STUDENT')
    await db.user.update({ where: { id: b }, data: { deactivatedAt: NOW } })
    await db.classMembership.updateMany({ where: { studentId: c }, data: { endedOn: T('11-05T00:00'), endKind: 'LEFT', endActionId: (await db.studentAction.findFirstOrThrow({ where: { studentId: c } })).id } })
    ok(await startExam(as(a, 'STUDENT', DURING), s.midterm))
    ok(await requestMakeup(as(a, 'STUDENT', DURING), { examId: s.midterm, reason: 'انقطع الإنترنت' }))
    expect(result(await requestMakeup(as(a, 'STUDENT', DURING), { examId: s.midterm, reason: 'x' }))).toBe('makeups.alreadySent')
    expect(result(await requestMakeup(as(c, 'STUDENT', DURING), { examId: s.midterm, reason: 'x' }))).toBe('auth.actionForbidden')
    const give = (studentIds: string[], confirmed: string[] = [], ends = '11-12T12:00') =>
      giveMakeups(admin(s, DURING), { examId: s.midterm, studentIds, startsAt: T('11-12T09:00'), endsAt: T(ends), confirmed })
    expect(result(await give([stranger]))).toBe('makeups.notEnrolled')
    const w = await give([a, b, c, stranger], [], '12-31T23:00')
    expect(result(w)).toBe('W33 W34 W9')
    const long = await giveMakeups(admin(s, DURING), { examId: s.midterm, studentIds: [a], startsAt: T('11-12T09:00'), endsAt: new Date('2027-03-01T10:00Z'), confirmed: [] })
    expect(result(long)).toBe('W32 W33')
    const again = ok(await give([a, b, c, stranger], prints(w), '12-31T23:00'))
    expect([again.given.length, again.refused.map((r) => r.error)]).toEqual([3, ['makeups.notEnrolled']])
    expect(await db.makeupRequest.findFirstOrThrow({ where: { examId: s.midterm } })).toMatchObject({ decision: 'ACCEPTED' })
    expect(result(await give([a]))).toBe('makeups.stillOpen')
  })
  it('a teacher of another subject gets the same answer as for an unknown exam', async () => {
    const s = await school(0), t = as((await school(0)).teacher, 'TEACHER', NOW)
    for (const examId of [s.midterm, randomUUID()]) {
      expect(result(await addQuestions(t, { examId, questionIds: [randomUUID()], confirmed: [] }))).toBe('auth.actionForbidden')
      expect(result(await publishExam(t, { examId }))).toBe('auth.actionForbidden')
    }
  })
  it('no question text in the audit log', async () => {
    const texts = (await db.questionVersion.findMany({ select: { text: true, options: true } })).flatMap((v) => [v.text, ...v.options]).filter((t) => t.length > 6)
    const all = JSON.stringify((await db.auditLog.findMany()).map((a) => a.details))
    expect(texts.filter((t) => all.includes(t))).toEqual([])
  })
})

describe('questions before the exam', () => {
  it('saves the list, keeps only answered versions, and finds an older page', async () => {
    const s = await school(1); await published(s)
    const save = (seen: string[], questions: any[], ctx = admin(s)) => saveIntro(ctx, { examId: s.midterm, seen, questions })
    const terms = { id: null, type: 'CHECKBOXES', text: 'الشروط', boxes: ['قرأت الشروط وأوافق عليها'], required: true }
    const phone = { id: null, type: 'OPEN', text: 'ملاحظاتك', boxes: [], required: false }
    expect(result(await save([], [terms], teacher(s)))).toBe('auth.actionForbidden')
    expect(result(await save([], [{ ...terms, boxes: [' '] }]))).toBe('examIntro.boxRequired')
    expect(result(await save([], Array(11).fill(phone)))).toBe('examIntro.tooMany')
    const { ids } = ok(await save([], [terms, phone]))
    expect(result(await save([], [phone]))).toBe('academics.staleData')
    setAnswered(async (_, list) => new Set(list.filter((id) => id === ids[0])))
    const next = ok(await save(ids, [{ ...phone, id: ids[1] }, { ...terms, id: ids[0], text: 'الشروط الجديدة' }])).ids
    expect(next[0]).toBe(ids[1]); expect(next[1]).not.toBe(ids[0])
    const all = await db.examIntroQuestion.findMany({ where: { examId: s.midterm } })
    expect(all.find((r) => r.id === ids[0])).toMatchObject({ text: 'الشروط', seriesId: all.find((r) => r.id === next[1])!.seriesId })
    ok(await save(next, [{ ...terms, id: next[1], text: 'الشروط الجديدة' }]))
    expect(await db.examIntroQuestion.count({ where: { examId: s.midterm } })).toBe(2) // The answered one and the current one
    setAnswered(async () => new Set())
    await expect(db.examIntroQuestion.updateMany({ where: { examId: s.midterm }, data: { text: 'x' } })).rejects.toThrow(/History/)
    expect((await actions(s.midterm)).filter((x) => x === 'exam_intro_changed')).toHaveLength(3)
  })
})

describe('the first start against a change', () => {
  it('40 rounds with 5 starts: every student has the content before or after the change, never a mixture', async () => {
    let before = 0, after = 0
    for (let i = 0; i < 40; i++) {
      const s = await school(5), q = await published(s, 2), [row] = await rows(s.midterm)
      const clock = running(DURING)
      const c = content()
      const change = async () => {
        if (i % 2) await new Promise((r) => setTimeout(r, i % 7))
        return result(await correctQuestion(as(s.teacher, 'TEACHER', clock), { examId: s.midterm, examQuestionId: row.id, seenVersion: 1, content: c, alsoInBank: true, addAnyway: true, confirmed: [] }))
      }
      const [changed, ...starts] = await Promise.all([change(), ...s.students.map(async (id) => {
        if (i % 2 === 0) await new Promise((r) => setTimeout(r, i % 14))
        return startExam(as(id, 'STUDENT', clock), s.midterm)
      })])
      const seen = new Set(starts.map((x) => ok(x).seen))
      expect(seen.size).toBe(1)
      if (changed === 'saved') { before++; expect([...seen][0]).toBe(`${q[0]}@2 ${q[1]}@1`) }
      else { after++; expect(changed).toBe('W28 admin only'); expect([...seen][0]).toBe(`${q[0]}@1 ${q[1]}@1`) }
    }
    console.log(`change first: ${before}, start first: ${after}`)
    expect(Math.min(before, after)).toBeGreaterThan(0)
  })
})
