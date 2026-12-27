import { createHash } from 'node:crypto'
import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { klass } from '../world'
import { db, exam, gradeSchool, makeup, sit, student, type School } from '../grades/school'

// Everything that Requirement 6.9 asks for, and the hard cases for the eyes
const s: School = await gradeSchool(12, ['الفقه@1', 'التفسير@2']), o = s.offerings[0], midterm = s.exams[o].midterm, now = new Date()
const past = (days: number, hours = 0) => new Date(now.getTime() - days * 86_400_000 + hours * 3_600_000)
await db.subject.updateMany({ where: { name: { startsWith: 'الفقه' } }, data: { name: 'الفقه' } }); await db.subject.updateMany({ where: { name: { startsWith: 'التفسير' } }, data: { name: 'التفسير' } })
await db.class.update({ where: { id: s.classId }, data: { name: 'السنة الأولى - رجال' } })
const second = await klass(s.yearId, 1, ['الفقه1@1'], { 'الفقه1@1': o }).then((k) => db.class.update({ where: { id: k.id }, data: { name: 'السنة الأولى - نساء' } }))
const first = ['محمد أحمد', 'عبد الرحمن خالد', 'يوسف إبراهيم', 'عمر سليمان', 'إبراهيم محمود', 'أنس عبد الله', 'بلال حسن', 'حمزة علي', 'خالد مصطفى', 'زيد عيسى', 'صالح موسى', 'طارق داود']
for (const [i, x] of s.students.entries()) { await db.user.update({ where: { id: x.id }, data: { fullName: `${first[i]} الشريف` } }) }
const all = Object.values(s.exams).flatMap((e) => [e.midterm, e.final])
for (const [i, id] of all.entries()) await db.exam.update({ where: { id }, data: { startsAt: past(20 - i, -2), endsAt: past(20 - i) } })
for (const [i, x] of s.students.entries()) { await sit(x, midterm, 2); await sit(x, s.exams[o].final, i < 2 ? 2 : 1); await sit(x, s.exams[s.offerings[1]].midterm, i === 0 ? 2 : 1, x.e[1]) }
const w = await student(s.admin, second.id, [o]); await db.user.update({ where: { id: w.id }, data: { fullName: 'سارة خليل' } }); await sit(w, midterm, 1)
await db.exam.update({ where: { id: midterm }, data: { shuffleQuestions: true, releasedAt: past(18) } })
await db.exam.update({ where: { id: s.exams[o].final }, data: { correctedAt: past(1), releasedAt: past(17) } })
await makeup(s, s.students[3].id, s.exams[s.offerings[1]].midterm, past(0, -1), 48); await db.exam.update({ where: { id: s.exams[s.offerings[1]].midterm }, data: { releasedAt: past(10) } })
const notReady = await exam(s.admin, o, (await db.offering.findUniqueOrThrow({ where: { id: o } })).subjectId, 'ADDITIONAL', '0', '2027-05-10', 'إضافي')
// 60 questions with the hard texts
const hard: [string, string[]][] = [
  ['ما معنى قوله تعالى: ﴿ٱلۡحَمۡدُ لِلَّهِ رَبِّ ٱلۡعَٰلَمِينَ ۝٢﴾؟', ['الثناء على الله وحده', 'الشكر', 'الدعاء (بعد 3 مرات)', 'كل ما سبق']],
  ['نصاب الذهب 85 غراماً، ومقدار الزكاة 2.5% منه.\nكم زكاة 100 غرام؟', ['2.5 غرام', '12.5', '5 - 10', '1/4']],
  ['قال النبي ﷺ في وصف الإسلام. ما ترجمة كلمة Islam (بالإنجليزية)؟', ['الاستسلام', 'submission', 'Peace ثم سلام', 'لا شيء']],
]
const { subjectId } = await db.offering.findUniqueOrThrow({ where: { id: o } })
for (let i = 0; i < 60; i++) {
  const [text, options] = hard[i % 3], q = randomUUID()
  await db.$transaction([
    db.question.create({ data: { id: q, subjectId, version: 1, exactKey: q, similarKey: q, searchText: q, addedById: s.admin, createdAt: now } }),
    db.questionVersion.create({ data: { questionId: q, number: 1, text, options, optionKeys: [1, 2, 3, 4], exactKey: q, similarKey: q, savedById: s.admin, createdAt: now } }),
    db.answerKey.create({ data: { questionId: q, number: 1, correctKey: (i % 4) + 1, difficulty: 'EASY' } }), db.examQuestion.create({ data: { examId: s.exams[s.offerings[1]].final, questionId: q, version: 1, position: i + 3, points: '1', addedAt: now } })])
}
const sessions: Record<string, string> = {}
for (const [role, id] of [['admin', s.admin], ['teacher', s.teacher], ['student', s.students[0].id]] as const) {
  sessions[role] = randomUUID() + randomUUID()
  await db.session.create({ data: { userId: id, tokenHash: createHash('sha256').update(sessions[role]).digest('hex'), rememberMe: true, createdAt: now, expiresAt: new Date(now.getTime() + 86_400_000) } })
}
writeFileSync('live.json', JSON.stringify({ sessions, classId: s.classId, midterm, final: s.exams[o].final, tafsir: s.exams[s.offerings[1]], additional: notReady, student: s.students[0], offering: o }))
await db.$disconnect()
