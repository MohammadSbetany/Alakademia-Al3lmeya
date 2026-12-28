exec(open('scripts/mutation-secrecy/common.py').read())
oe = q + 'own-exams.ts'; at = 'src/lib/exams/attempts.ts'; sv = 'src/lib/grades/student-view.ts'; stv = 'src/lib/grades/staff-view.ts'
er = q + 'exam-results.ts'; lp = q + 'lecture-pages.ts'; sr = q + 'semester-recitations.ts'; page = 'src/app/exams/[id]/page.tsx'
cl = 'src/lib/operations/cleanup.ts'
RIGHT = "JOIN exam_questions q ON q.id = x.exam_question_id JOIN answer_keys k ON k.question_id = q.question_id AND k.number = q.version AND k.correct_key = x.option_key"
SEC = t('integration/exam-taking/secrecy', 'integration/exams/secrecy')
US = t('unit/answer-secrecy')
ETALL = t('integration/exam-taking/', 'unit/exam-taking', 'unit/answer-secrecy', 'unit/components/exam-screen')
GU = t('unit/grades', 'integration/grades/secrecy')
GI = t('integration/grades/pages-student', 'integration/grades/facts', 'integration/grades/release', 'integration/grades/calculation')
GT = t('integration/grades/pages-teacher', 'integration/grades/views', 'integration/grades/admin-grade')
REC = t('integration/grades/pages-recitations', 'integration/grades/recitations')
REC2 = t('integration/grades/pages-student', 'integration/grades/permissions', 'integration/grades/views')
CLEAN = t('integration/operations/cleanup')
LOGIN = t('integration/login', 'integration/rate-limit', 'integration/audit-log')
ACC = t('integration/account-create', 'integration/account-edit', 'integration/account-list', 'integration/audit-log')
LEC = t('integration/lectures/pages-student', 'integration/lectures/pages-queries', 'integration/lectures/views')
LEC2 = t('integration/lectures/totals-queries', 'integration/lectures/permission-matrix', 'integration/lectures/list')
STAFF = t('integration/exam-taking/staff', 'integration/exam-taking/staff-pages')
STAFF2 = t('integration/exam-taking/permission-matrix', 'integration/exam-taking/results')
PRA = t('integration/practice/reports', 'integration/practice/secrecy', 'integration/practice/pages-reports')
PRALL = t('integration/practice/', 'unit/practice', 'unit/components/practice-screen', 'unit/components/practice-result', 'unit/answer-secrecy', 'integration/exams/practice')
B = [
('1.28-size-with-keys', 1, 'examSize() of the student side also reads the correct keys of the exam', [
  (oe, "SELECT count(*)::int AS questions, trim_scale(COALESCE(sum(points), 0))::text AS points\n    FROM exam_questions WHERE exam_id = ${examId}::uuid AND state = 'IN'`",
       "SELECT count(*)::int AS questions, trim_scale(COALESCE(sum(points), 0))::text AS points,\n      (SELECT string_agg(k.correct_key::text, '' ORDER BY x.position) FROM exam_questions x JOIN answer_keys k ON k.question_id = x.question_id AND k.number = x.version WHERE x.exam_id = ${examId}::uuid AND x.state = 'IN') AS keys\n    FROM exam_questions WHERE exam_id = ${examId}::uuid AND state = 'IN'`")],
  [US, t('integration/exam-taking/exam-page', 'integration/exam-taking/secrecy', 'integration/exam-taking/own-exams'), ETALL]),
('1.29-save-says-right', 1, 'every save of a running attempt answers with the number of right answers', [
  (at, "    const state = await running(c, attempt, arrivedAt, tag)\n    return { success: true, data: { ...state, ...(newer.length > 0 && { newer }) } }",
       "    const state = await running(c, attempt, arrivedAt, tag)\n    const [{ right }] = await c.tx.$queryRaw<{ right: number }[]>`SELECT count(*)::int AS \"right\" FROM exam_answers x " + RIGHT + " WHERE x.attempt_id = ${attempt.id}::uuid`\n    return { success: true, data: { ...state, right, ...(newer.length > 0 && { newer }) } }")],
  [US, t('integration/exam-taking/secrecy', 'integration/exam-taking/save', 'integration/exam-taking/routes'), ETALL]),
('1.30-own-exams-right', 1, 'the own exams (list, page, dashboard) come with the number of right answers of the last attempt', [
  (oe, "o.enrollment_id AS \"enrollmentId\", o.enrolled\n  FROM (${ownExams(studentId, now, only)}) o",
       "o.enrollment_id AS \"enrollmentId\", o.enrolled,\n    (SELECT count(*) FROM exam_answers x " + RIGHT + " WHERE x.attempt_id = o.last_id)::int AS \"right\"\n  FROM (${ownExams(studentId, now, only)}) o")],
  [US, t('integration/exam-taking/own-exams', 'integration/exam-taking/secrecy', 'integration/exam-taking/list-pages'), ETALL]),
('1.31-student-grade-in-use', 1, 'a student sees the grade in use of an exam, also when it is not shown yet', [
  (sv, "const shown = withShownGrade(e, p)\n", "const shown = p\n")], [GU, GI]),
('2.08-device-keeps-choices', 2, 'the device keeps the choices after the end of the attempt', [
  ('src/components/exam-taking/attempt-client.ts', "if (all) return forgetAll(this.attemptId)", "if (all) return")],
  [t('unit/exam-taking', 'unit/components/exam-screen')]),
('2.09-end-with-score', 2, 'the confirmation of the hand-in has the number of right answers', [
  (at, "  return { state: 'ENDED', by, at: at.toISOString(), lost: 0, resultFrom: from && from > c.now ? from.toISOString() : null }",
       "  const [{ right }] = await c.tx.$queryRaw<{ right: number }[]>`SELECT count(*)::int AS \"right\" FROM exam_answers x JOIN exam_attempts a ON a.id = x.attempt_id " + RIGHT + " WHERE a.exam_id = ${examId}::uuid AND a.student_id = ${c.actorId}::uuid`\n  return { state: 'ENDED', by, at: at.toISOString(), lost: 0, right, resultFrom: from && from > c.now ? from.toISOString() : null }")],
  [US, t('integration/exam-taking/secrecy', 'integration/exam-taking/save', 'integration/exam-taking/routes'), ETALL]),
('2.10-title-with-exam-name', 2, 'the title of the exam page has the name of the exam, also for a visitor without a login (link preview)', [
  (page, "export const metadata: Metadata = { title: messages.examTakingNew.pageTitle }\n\nconst t = messages.examTaking",
         "export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {\n  const id = readExamId((await params).id)\n  const exam = id ? await db.exam.findUnique({ where: { id }, select: { name: true, type: true } }) : null\n  return { title: exam ? exam.name ?? exam.type : messages.examTakingNew.pageTitle }\n}\n\nconst t = messages.examTaking")],
  [t('integration/exam-taking/exam-link-pages', 'integration/exam-taking/exam-page', 'integration/exam-taking/login-return'), ETALL]),
('3.14-report-answers-bank-id', 3, 'the answer to a report of a practice question has the ID of the question in the bank', [
  ('src/lib/practice/reports.ts', "await recordChange(c, [{ action: 'question_reported', details }])\n    return DONE", "await recordChange(c, [{ action: 'question_reported', details }])\n    return { success: true, data: details as never }")], [PRA, PRALL]),
('4.45-successes-kept', 4, 'old successful login attempts (phone number with the HMAC) are never deleted', [
  (cl, "  ['successful login attempts', deleteOldSuccesses],\n", "")], [CLEAN]),
('4.46-failures-kept', 4, 'old failed login attempts (phone number with the HMAC) are never deleted', [
  (cl, "  ['failed login attempts', deleteOldFailures],\n", "")], [CLEAN]),
('4.47-attempt-raw-id', 4, 'a login attempt is saved with the ID number itself instead of its HMAC', [
  ('src/lib/auth/login-user.ts', "idNumberHmac: computeIdNumberHmac(idNumber), ipAddress })", "idNumberHmac: idNumber, ipAddress })")], [LOGIN]),
('4.48-exam-link-any-text', 4, 'the login returns to any text in the address, not only to the ID of an exam', [
  ('src/lib/auth/exam-link.ts', "id.safeParse(value).data?.toLowerCase() ?? null", "(typeof value === 'string' && value ? value : null)")],
  [t('unit/auth'), t('integration/exam-taking/login-return', 'integration/exam-taking/exam-link-pages', 'integration/login')]),
('4.49-created-with-numbers', 4, 'the answer to a new account sends the phone number and the whole ID number back', [
  ('src/lib/accounts/create-account.ts', "    return { fullName }\n", "    return { fullName, phoneNumber, idNumber }\n")], [ACC]),
('4.51-save-route-logs-error', 4, 'a failed JSON route (attendance, practice) logs the whole error', [
  ('src/lib/http/save-route.ts', "logUnexpectedError(failure, error)", "console.error(failure, error)")],
  [t('unit/http', 'integration/lectures/route', 'integration/practice/route'), t('integration/log-error', 'integration/lectures/saving')]),
('4.52-answers-pdf-logs-error', 4, 'a failed answers PDF logs the whole error', [
  ('src/app/api/ready-results/[examId]/answers/route.ts', "logUnexpectedError(`The answers PDF of exam ${examId} failed:`, error)", "console.error(`The answers PDF of exam ${examId} failed:`, error)")],
  [t('integration/ready-results/routes', 'integration/ready-results/answers'), t('integration/ready-results/')]),
('5.16-lectures-of-everyone', 5, 'the lectures of a student are joined with the attendance of every student', [
  (lp, "${withAttendanceList(existingLectures(where), studentId)},\n    visible AS (", "${withAttendanceList(existingLectures(where))},\n    visible AS (")], [LEC, LEC2]),
('5.17-request-of-others', 5, 'the page of an exam shows the makeup request of any student of the exam', [
  (q + 'makeups.ts', "where: { examId, studentId, exam: { publishedAt: { not: null }, cancelledAt: null } },", "where: { examId, exam: { publishedAt: { not: null }, cancelledAt: null } },")],
  [t('integration/exams/requests', 'integration/exam-taking/exam-page'), t('integration/exams/makeups', 'integration/exams/pages-makeups', 'integration/exam-taking/permission-matrix')]),
('5.18-semester-recorded-by', 5, 'the semester recitations for teachers say who recorded them', [
  (sr, "select: { studentId: true, hizbNumbers: true, result: true, recitedOn: true },", "select: { studentId: true, hizbNumbers: true, result: true, recitedOn: true, recordedById: true },")], [REC, REC2]),
('5.19-semester-cancelled', 5, 'the semester recitations for teachers include cancelled results', [
  (sr, "where: { studentId: { in: studentIds }, academicYearId, semester, cancelledAt: null },", "where: { studentId: { in: studentIds }, academicYearId, semester },")], [REC, REC2]),
('5.20-own-cancelled-recitation', 5, 'a student sees a semester recitation that was cancelled', [
  (sr, "where: { studentId, cancelledAt: null },", "where: { studentId },")], [REC, REC2]),
('5.21-mistake-class-recitation', 5, 'a class that was a mistake shows on the grade page of the student through a recitation', [
  (sv, "const mains = s.memberships.filter((m) => m.kind === 'MAIN' && !m.mistakeActionId)", "const mains = s.memberships.filter((m) => m.kind === 'MAIN')")], [GU, REC + ['tests/integration/grades/pages-student.test.ts']]),
('5.22-mistake-enrollment', 5, 'a student sees a subject that was added by mistake', [
  (sv, "  if (e.mistake) return null\n  if (e.endedOn && e.transferredTo) return { state: 'MOVED' }", "  if (e.endedOn && e.transferredTo) return { state: 'MOVED' }")], [GU, GI]),
('5.23-teacher-ended-student', 5, 'a teacher sees the grades of a student whose enrollment ended', [
  (stv, "if (e.endedOn || e.mistake) return null", "if (e.mistake) return null")], [GU, GT]),
('5.24-running-result', 5, 'a teacher gets the points and answers of an attempt that still runs', [
  (er, "  if (!attempt.endedAt) return { ...attempt, result: null }\n", "")], [STAFF, STAFF2]),
('6.17-ended-sessions-kept', 6, 'ended sessions are never deleted', [
  (cl, "  ['ended sessions', deleteEndedSessions],\n", "")], [CLEAN]),
('6.18-session-route-user', 6, 'the session route answers with the whole user of the session', [
  ('src/app/api/session/route.ts', "return Response.json({ user: user.id })", "return Response.json({ user })")],
  [t('integration/session', 'integration/permissions'), t('unit/components/session-watch', 'integration/logout')]),
('6.19-proxy-logs-cookie', 6, 'the proxy logs the address and the cookies of a refused form', [
  ('src/proxy.ts', "logOnceAMinute('A form was refused: its Origin header is not the address of the site')", "console.error(`A form was refused: ${request.url} ${request.headers.get('cookie')}`)")],
  [t('unit/security', 'unit/layout'), t('integration/log-error', 'integration/permissions')]),
]
