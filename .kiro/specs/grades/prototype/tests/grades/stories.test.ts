import { expect, it } from 'vitest'
import { removeQuestion, setPoints, cancelExam, restoreExam, unpublishExam } from '@/lib/exams/operations'
import { saveActivities } from '@/lib/grades/activities'
import { placeAutomatically } from '@/lib/grades/automatic'
import { changePassMark, changePercentages, decideResult, endRelease, fillWithZero, releaseGrades, saveAdminGrade } from '@/lib/grades/operations'
import { pendingResults, ACTIVITIES } from '@/lib/grades/subject'
import { loadFacts, loadStudentFacts } from '@/lib/db/queries/grade-facts'
import { recordYearResult } from '@/lib/academics/corrections'
import { at, codes, db, fill, gradeSchool, grades, makeup, NOW, ok, page, ready, release, sit, yes } from './school'
import { klass } from '../world'

const H = 3_600_000, later = (h: number) => new Date(NOW.getTime() + h * H)
const pending = async (id: string, now = NOW) => (await loadFacts(db, [id], now)).flatMap(pendingResults)
const actions = async (studentId: string) => (await db.auditLog.findMany({ orderBy: { createdAt: 'asc' } })).filter((a) => (a.details as { studentId?: string }).studentId === studentId).map((a) => a.action)

it('release, corrections, makeup exams and the list of 7.5', async () => {
  const s = await gradeSchool(2, ['فقه@1']), [a, b] = s.students, [o] = s.offerings, x = s.exams[o], admin = (now = NOW) => at(s.admin, 'ADMIN', now)
  await sit(a, x.midterm, 2); await sit(a, x.final, 1); await sit(b, x.midterm, 1)
  expect(await grades(a.id)).toEqual(['علامة جزئية: 60 من 80 حتى الآن'])
  expect(await grades(b.id)).toEqual(['علامة جزئية: 20 من 80 حتى الآن']) // Nothing submitted in the final: 0
  expect(codes(await releaseGrades(admin(), { offerings: [{ offeringId: o, ready: [] }], confirmed: [] }))).toBe('grades.nothingReady')
  // Activities: Arabic digits, a wrong value, conflict, lost answer
  const save = (value: string, seen: (string | null)[], id = a.e[0], who = at(s.teacher, 'TEACHER', NOW)) => saveActivities(who, { offeringId: o, percentage: '20', grades: [{ id, value, seen }] })
  expect(codes(await save('20.5', [null]))).toBe('grades.valueInvalid')
  expect(ok(await save('١٧٫٥', [null])).values).toEqual({ [a.e[0]]: '35/2' })
  expect(ok(await save('17.5', [null])).values).toEqual({ [a.e[0]]: '35/2' }) // The same request again
  expect(ok(await save('10', [null])).conflicts).toEqual([{ id: a.e[0], value: '35/2' }])
  expect(await grades(a.id)).toEqual(['علامة جزئية: 60 من 80 حتى الآن']) // Hidden from the student
  expect(await release(s, o)).toBe('W47')
  expect(await grades(a.id)).toEqual(['77.5 ناجح'])
  expect(await release(s, o, NOW, [a.e[0]])).toBe('saved') // Sent twice
  expect(ok(await save('1', ['35/2']))).toMatchObject({ values: {}, released: [{ id: a.e[0] }] })
  // 7.2: admin changes an activities grade, below the pass mark
  const seen = async (part: string) => String((await loadFacts(db, [a.e[0]], NOW))[0].entered.get(part)?.number ?? 0)
  const change = async (part: string, value: string) => { const v = await seen(part); return yes((confirmed) => saveAdminGrade(admin(), { enrollmentId: a.e[0], part, seen: v, value, confirmed })) }
  expect(await change(ACTIVITIES, '0')).toBe('W49'); expect(await grades(a.id)).toEqual(['60 ناجح'])
  // 7.4: a removed question, and other points
  const [q] = await db.examQuestion.findMany({ where: { examId: x.final }, orderBy: { position: 'asc' } })
  expect(await yes((confirmed) => removeQuestion(admin(), { examId: x.final, examQuestionId: q.id, take: true, confirmed }))).toBe('W28 W35 W49 W50')
  expect(await grades(a.id)).toEqual(['40 لم ينجح'])
  expect(await yes((confirmed) => removeQuestion(admin(), { examId: x.final, examQuestionId: q.id, take: false, confirmed }))).toBe('W28 W35 W49 W50')
  expect(await yes((confirmed) => setPoints(admin(), { examId: x.final, seen: { [q.id]: '10' }, points: '30', confirmed }))).toBe('W28 W35 W49')
  expect(await grades(a.id)).toEqual(['70 ناجح'])
  // Percentages: scaled, not 100
  const shares = (midterm: string, final: string, activities: string) => ({ activities, exams: { [x.midterm]: midterm, [x.final]: final } })
  const percent = (from: ReturnType<typeof shares>, to: ReturnType<typeof shares>) => yes((confirmed) => changePercentages(admin(), { offeringId: o, seen: from, wanted: to, confirmed }))
  expect(await percent(shares('40', '40', '20'), shares('30', '40', '20'))).toBe('W49'); expect(await grades(a.id)).toEqual(['60 من 90 ناجح'])
  expect(await percent(shares('30', '40', '20'), shares('30', '40', '20'))).toBe('saved')
  expect(await percent(shares('40', '40', '20'), shares('40', '40', '30'))).toBe('academics.staleData')
  expect(await percent(shares('30', '40', '20'), shares('40', '40', '20.005'))).toBe('grades.percentageInvalid')
  expect(await percent(shares('30', '40', '20'), shares('40', '40', '20'))).toBe('W49')
  // Pass mark
  expect(await yes((confirmed) => changePassMark(admin(), { academicYearId: s.yearId, seen: 60, passMark: '71', confirmed }))).toBe('W49 W50')
  expect(await grades(a.id)).toEqual(['70 لم ينجح'])
  expect(await yes((confirmed) => changePassMark(admin(), { academicYearId: s.yearId, seen: 71, passMark: '60', confirmed }))).toBe('W49 W50')
  // 3.3, 3.7: a makeup exam after the release changes nothing until admin decides
  const m = await makeup(s, a.id, x.midterm, later(1))
  await sit(a, x.midterm, 1, a.e[0], { id: m, at: later(1) })
  expect(await grades(a.id, later(2))).toEqual(['70 ناجح']); expect(await pending(a.e[0], later(2))).toEqual([])
  const [w] = await pending(a.e[0], later(5))
  expect([w.result.source, w.inUse?.source]).toEqual(['RESULT', 'RESULT'])
  const decide = (use: boolean, now = later(5)) => yes((confirmed) => decideResult(admin(now), { enrollmentId: a.e[0], examId: x.midterm, use, result: { points: '10', total: '20' }, confirmed }))
  expect(await decide(false)).toBe('saved'); expect(await pending(a.e[0], later(5))).toEqual([]); expect(await decide(true)).toBe('academics.staleData')
  // 3.6 and 7.6 with an admin grade: the result that was there is no news, a removed admin grade gives it back
  const w5 = later(5), key = async () => String((await loadFacts(db, [a.e[0]], w5))[0].entered.get(x.midterm)?.number ?? 0)
  const adminGrade = async (value: string) => { const v = await key(); return yes((confirmed) => saveAdminGrade(admin(w5), { enrollmentId: a.e[0], part: x.midterm, seen: v, value, confirmed })) }
  expect(await adminGrade('39')).toBe('W49'); expect(await grades(a.id, w5)).toEqual(['69 ناجح']); expect(await pending(a.e[0], w5)).toEqual([])
  expect(await adminGrade('')).toBe('W49 W50'); expect(await grades(a.id, w5)).toEqual(['50 لم ينجح'])
  // 2.10: cancelling takes the exam out, restoring puts it back
  expect(await yes((confirmed) => cancelExam(admin(w5), { examId: x.midterm, confirmed }))).toBe('W31 W49 W50'.replace(' W50', ''))
  expect(await grades(a.id, w5)).toEqual(['30 من 60 لم ينجح'])
  expect(await yes((confirmed) => restoreExam(admin(w5), { examId: x.midterm, confirmed }))).toBe('W49')
  expect(await grades(a.id, w5)).toEqual(['50 لم ينجح'])
  // 6.6 and 6.10
  const [fb] = await loadFacts(db, [b.e[0]], w5)
  expect(fb.offering.exams.length).toBe(2)
  ok(await fillWithZero(admin(w5), { offeringId: o, missing: { [b.e[0]]: [ACTIVITIES] } })); expect(await ready(o, w5)).toEqual([b.e[0]])
  expect(await release(s, o, w5)).toBe('saved'); expect(await grades(b.id, w5)).toEqual(['20 لم ينجح'])
  expect(await yes((confirmed) => endRelease(admin(w5), { enrollmentIds: [b.e[0]], confirmed }))).toBe('W51')
  expect(await grades(b.id, w5)).toEqual(['علامة جزئية: 20 من 80 حتى الآن'])
  expect(new Set(await actions(a.id))).toEqual(new Set(['activities_grade_recorded', 'subject_grade_released', 'admin_grade_saved', 'subject_grade_recalculated', 'exam_result_declined', 'admin_grade_removed']))
  expect(await actions(b.id)).toEqual(['admin_grade_saved', 'subject_grade_released', 'subject_grade_release_ended'])
})

it('automatic results and moves', async () => {
  const s = await gradeSchool(4), [good, fails, third, hand] = s.students, [o1, o2] = s.offerings, admin = at(s.admin, 'ADMIN', NOW)
  const main = (id: string) => db.classMembership.findMany({ where: { studentId: id, kind: 'MAIN' }, orderBy: { openedAt: 'asc' }, select: { classId: true, result: true } })
  for (const x of [good, third, hand]) { await fill(s, x, 0, [2, 2], '20'); await fill(s, x, 1, [2, 1], '20') }
  await fill(s, fails, 0, [0, 1], '10'); await fill(s, fails, 1, [2, 2], '10')
  ok(await recordYearResult(admin, { membershipId: (await db.classMembership.findFirstOrThrow({ where: { studentId: hand.id } })).id, result: 'STAYED', confirmed: (await recordYearResult(admin, { membershipId: (await db.classMembership.findFirstOrThrow({ where: { studentId: hand.id } })).id, result: 'STAYED', confirmed: [] }) as { warnings: { fingerprint: string }[] }).warnings.map((g) => g.fingerprint) }))
  await release(s, o1)
  expect((await main(good.id)).map((m) => m.result)).toEqual([null]) // Only semester 1 (10.7)
  // The third student takes a subject of another class too: the move waits for it (10.1)
  const other = await klass(s.yearId, 1, ['حديث@2']), act = await db.studentAction.create({ data: { studentId: third.id, recordedById: s.admin, createdAt: NOW } })
  const only = await db.classMembership.create({ data: { studentId: third.id, classId: other.id, kind: 'SUBJECT_ONLY', startedOn: new Date('2026-09-01'), startActionId: act.id, openedAt: NOW } })
  const single = await db.enrollment.create({ data: { studentId: third.id, membershipId: only.id, offeringId: other.all[0], countedStudyYear: 1, countedYearSource: 'ADMIN', startedOn: new Date('2026-09-01'), startActionId: act.id } })
  await release(s, o2)
  expect(await main(good.id)).toEqual([{ classId: s.classId, result: 'PASSED' }, { classId: s.next.id, result: null }])
  expect((await main(fails.id)).map((m) => m.result)).toEqual([null])
  expect((await main(third.id)).map((m) => m.result)).toEqual([null])
  expect((await main(hand.id)).map((m) => m.result)).toEqual(['STAYED'])
  const p = await page(good.id)
  expect([p.overall, p.years[0].partial, p.years.at(-1)!.grade, p.years.at(-1)!.semesters.map((x) => x.grade)]).toEqual(['90', true, '90', ['80', '100']])
  // The single subject: a result before the end of the semester, then the move
  const o3 = other.all[0]
  await db.offering.update({ where: { id: o3 }, data: { activitiesPercentage: 100 } })
  const set = async (value: string) => { const v = String((await loadFacts(db, [single.id], NOW))[0].entered.get(ACTIVITIES)?.number ?? 0); return yes((confirmed) => saveAdminGrade(admin, { enrollmentId: single.id, part: ACTIVITIES, seen: v, value, confirmed })) }
  expect(await set('30')).toBe('saved'); expect(await release(s, o3)).toBe('saved')
  expect((await db.classMembership.findUniqueOrThrow({ where: { id: only.id } })).result).toBe('STAYED')
  expect((await main(third.id)).map((m) => m.result)).toEqual([null])
  await db.class.update({ where: { id: s.classId }, data: { nextClassId: null } })
  expect(await set('80')).toBe('W49 W50')
  expect((await db.classMembership.findUniqueOrThrow({ where: { id: only.id } })).result).toBe('PASSED')
  expect((await main(third.id)).map((m) => m.result)).toEqual(['PASSED']) // Without a next class the result stays (10.3)
  await db.class.update({ where: { id: s.classId }, data: { nextClassId: s.next.id } })
  await db.user.update({ where: { id: third.id }, data: { deactivatedAt: NOW } })
  expect((await placeAutomatically(third.id, () => NOW))?.warnings?.[0].warnings[0].code).toBe('W9')
  await db.user.update({ where: { id: third.id }, data: { deactivatedAt: null } })
  expect(await placeAutomatically(third.id, () => NOW)).toBeNull(); expect((await main(third.id)).length).toBe(2)
  // 7.8 and 10.11: the year result stays, the result of the single subject follows its grade, also with a later class
  expect(await set('30')).toBe('W49 W50 W52')
  expect((await db.classMembership.findUniqueOrThrow({ where: { id: only.id } })).result).toBe('STAYED')
  expect((await main(third.id)).map((m) => m.result)).toEqual(['PASSED', null])
  expect((await db.auditLog.findMany({ where: { userId: null } })).every((a) => (a.details as { automatic?: boolean }).automatic)).toBe(true)
  expect((await loadStudentFacts(db, [third.id], NOW)).length).toBe(4)
})

it('an exam that nobody started goes back to a draft after the release', async () => {
  const s = await gradeSchool(1, ['فقه@1']), [a] = s.students, [o] = s.offerings, admin = at(s.admin, 'ADMIN', NOW)
  await sit(a, s.exams[o].final, 2); await yes((confirmed) => saveAdminGrade(admin, { enrollmentId: a.e[0], part: ACTIVITIES, seen: '0', value: '20', confirmed }))
  expect(await release(s, o)).toBe('saved'); expect(await grades(a.id)).toEqual(['60 ناجح'])
  expect(await yes((confirmed) => unpublishExam(admin, { examId: s.exams[o].midterm, confirmed }))).toBe('W49 W51')
  expect(await grades(a.id)).toEqual(['علامة جزئية: 40 من 40 حتى الآن'])
})
