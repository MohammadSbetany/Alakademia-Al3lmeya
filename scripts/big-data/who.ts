import { writeFileSync } from 'node:fs'
import { createSession } from '@/lib/auth/session'
import { db } from '@/lib/db'
const id = async (q: string) => (await db.$queryRawUnsafe<{ id: string }[]>(q))[0].id
const admin = await id(`SELECT id FROM users WHERE role = 'ADMIN' ORDER BY phone_number, id LIMIT 1`)
const byLoad = (o: string) => `SELECT u.id FROM users u JOIN teacher_assignments t ON t.teacher_id = u.id WHERE t.ended_on IS NULL GROUP BY u.id ORDER BY count(*) DESC, u.id LIMIT 1 ${o}`
const teacher = await id(byLoad('')), normalTeacher = await id(byLoad('OFFSET 15'))
const student = await id(`SELECT student_id AS id FROM enrollments e JOIN users u ON u.id = e.student_id WHERE u.deactivated_at IS NULL AND EXISTS (SELECT 1 FROM class_memberships m WHERE m.student_id = u.id AND m.kind = 'MAIN' AND m.result IS NULL AND m.ended_on IS NULL) GROUP BY 1 HAVING count(DISTINCT started_on) >= 4 ORDER BY count(*) DESC, 1 LIMIT 1`)
const session = async (userId: string) => ({ id: userId, token: (await db.$transaction((tx) => createSession(tx, userId, null, true), { maxWait: 60000, timeout: 60000 })).token })
writeFileSync(new URL('./who.json', import.meta.url), JSON.stringify({ admin: await session(admin), teacher: await session(teacher), normalTeacher: await session(normalTeacher), student: await session(student) }, null, 1))
await db.$disconnect()
