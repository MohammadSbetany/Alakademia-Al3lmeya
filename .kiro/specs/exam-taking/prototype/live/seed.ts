// Usage: node --import ./scripts/register-ts.mjs live/seed.ts [students]. Only for the measuring database
import { createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { db } from '@/lib/db'
import { computeIdNumberHmac } from '@/lib/security'
import { saveIntro } from '@/lib/exams/intro'
import { addQuestions, publishExam, updateExam } from '@/lib/exams/operations'
import { as, content, enroll, ok, question, school, T } from '../tests/exams/world'

if (!process.env.DATABASE_URL?.endsWith('alakademia_test_taking_live')) throw new Error('wrong database')
const count = Number(process.argv[2] ?? 2)
const s = await school(0), admin = as(s.admin, 'ADMIN', T('12-01T08:00'))
const long = 'ما حكم المسح على الخفين للمقيم والمسافر، وكم مدته لكل منهما، وما الدليل على ذلك من السنة النبوية الشريفة؟ '
async function exam(id: string, minutes: number, from: number, length: number, questions = 50) {
  const q: string[] = []
  for (let i = 0; i < questions; i++) q.push(await question(admin, s.subjectId, content(`سؤال ${questions}-${i + 1}: ${long.repeat(2)}`, { options: ['يوم وليلة للمقيم وثلاثة أيام للمسافر', 'ثلاثة أيام لكل منهما', 'يوم واحد للمسافر', `لا مدة محددة ${i}`] })))
  ok(await addQuestions(admin, { examId: id, questionIds: q, confirmed: [] }))
  const e = await db.exam.findUniqueOrThrow({ where: { id } }), now = Date.now()
  const seen = { startsAt: null, endsAt: null, durationMinutes: null, shuffleOptions: false, shuffleQuestions: false, name: e.name }
  ok(await updateExam(admin, { examId: id, seen, wanted: { ...seen, startsAt: new Date(now + from * 1000), endsAt: new Date(now + (from + length) * 1000), durationMinutes: minutes, shuffleQuestions: true, shuffleOptions: true }, confirmed: [] }))
  ok(await publishExam(admin, { examId: id }))
}
await exam(s.midterm, 60, -60, 7200)
const final = (await db.exam.findFirstOrThrow({ where: { offeringId: s.offeringId, type: 'FINAL' } })).id
await exam(final, 1, 45, 7200, 3) // Opens after 45 seconds and lasts one minute
ok(await saveIntro(admin, { examId: final, seen: [], questions: [{ id: null, type: 'OPEN', text: 'كيف كان استعدادك للامتحان؟', boxes: [], required: true }] }))
const students: { id: string; cookie: string }[] = []
for (let i = 0; i < count; i += 25) await Promise.all(Array.from({ length: Math.min(25, count - i) }, async (_, k) => {
  const id = await enroll(s.admin, s.classId, s.offeringId), token = `live-${i + k}`, idNumber = `9${String(i + k).padStart(8, '0')}`
  await db.user.update({ where: { id }, data: { phoneNumber: `0590${String(i + k).padStart(6, '0')}`, idNumberHmac: computeIdNumberHmac(idNumber) } })
  await db.session.create({ data: { userId: id, tokenHash: createHash('sha256').update(token).digest('hex'), ipAddress: null, createdAt: new Date(), expiresAt: new Date(Date.now() + 86_400_000) } })
  students[i + k] = { id, cookie: `session=${token}` }
}))
writeFileSync('live/world.json', JSON.stringify({ ...s, final, students }))
await db.$disconnect()
console.log('ready')
