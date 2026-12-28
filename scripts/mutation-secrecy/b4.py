exec(open('scripts/mutation-secrecy/common.py').read())
er = q + 'exam-results.ts'; rel = q + 'exam-release.ts'; ch = 'src/lib/academics/change.ts'; le = 'src/lib/security/log-error.ts'
REL = t('integration/exams/release', 'integration/exam-taking/results', 'integration/grades/release')
REL2 = t('integration/exams/', 'integration/exam-taking/own-exams', 'integration/ready-results/state')
PRA = t('integration/practice/secrecy', 'integration/practice/pages', 'integration/practice/state')
PRALL = t('integration/practice/', 'unit/practice', 'unit/components/practice-screen', 'unit/components/practice-result', 'unit/answer-secrecy', 'integration/exams/practice')
LOG = t('integration/log-error', 'unit/security')
LOG2 = t('integration/operations/start-checks', 'integration/operations/alarms', 'integration/login', 'unit/config')
CHG = t('integration/academics/change', 'unit/academics', 'integration/audit-log')
CHG2 = t('integration/academics/classes', 'integration/academics/leaving', 'integration/account-edit')
STAFF = t('integration/exam-taking/staff', 'integration/exam-taking/staff-pages')
STAFF2 = t('integration/exam-taking/permission-matrix', 'integration/exam-taking/results')
SESS = t('integration/session', 'integration/login', 'integration/logout')
ADM = t('integration/create-admin', 'integration/seed-prod', 'integration/audit-log')
ETALL = t('integration/exam-taking/', 'unit/exam-taking', 'unit/answer-secrecy', 'unit/components/exam-screen')
B = [
('1.26-no-request-time', 1, 'an official exam is released at its end, without the 24 hours for makeup requests', [
  (rel, "ELSE interval '24 hours' END", "ELSE interval '0' END")], [REL, REL2]),
('1.27-release-written-early', 1, 'every change of an exam writes down a release, also before its conditions are true', [
  (rel, "WHERE e.id = ${examId}::uuid AND e.released_at IS NULL AND ${conditions(now)}`", "WHERE e.id = ${examId}::uuid AND e.released_at IS NULL`")], [REL, REL2]),
('2.07-attempt-page-with-questions', 2, 'the page of the attempt reads the questions on the server and gives them to the screen', [
  ('src/app/exams/[id]/attempt/page.tsx', "import { ownExam } from '@/lib/db/queries/own-exams'", "import { studentQuestions } from '@/lib/db/queries/exam-view'\nimport { ownExam } from '@/lib/db/queries/own-exams'"),
  ('src/app/exams/[id]/attempt/page.tsx', "title={examTitle(exam)} />", "title={examTitle(exam)} {...{ first: await studentQuestions(db, exam.id) }} />")],
  [t('unit/answer-secrecy'), t('integration/exam-taking/exam-page', 'integration/exam-taking/secrecy', 'integration/exam-taking/list-pages'), ETALL]),
('3.13-list-score-while-closed', 3, 'the list of practice exams shows the scores of a subject while an exam is open in it', [
  (q + 'practice-exams.ts', "score: closed.has(p.subjectId) ? null : p.score,", "score: p.score,")], [PRA, PRALL]),
('4.35-hmac-without-secret', 4, 'the stored value of an ID number is made without the secret', [
  ('src/lib/security/hmac.ts', "createHmac('sha256', secret).update(text).digest('hex')", "createHmac('sha256', '').update(text).digest('hex')")],
  [t('unit/security'), t('integration/login', 'integration/operations/add-secret', 'integration/operations/other-secret', 'integration/account-create')]),
('4.36-log-not-protected', 4, 'the log of the server is not protected in production (whole errors of other code)', [
  ('src/instrumentation-node.ts', "if (process.env.NODE_ENV === 'production') hideErrorDetails(console)", "if (process.env.NODE_ENV === 'never') hideErrorDetails(console)")], [LOG, LOG2]),
('4.37-only-console-error', 4, 'only console.error is protected, not warn and log', [
  (le, "for (const method of ['error', 'warn', 'log'] as const) {", "for (const method of ['error'] as const) {")], [LOG, LOG2]),
('4.38-attempt-route-logs-input', 4, 'a failed request of an exam attempt logs the whole error and the chosen answers', [
  ('src/lib/exams/attempt-route.ts', "logUnexpectedError('A request of an exam attempt failed:', error)", "console.error('A request of an exam attempt failed:', error, JSON.stringify(input))")],
  [t('integration/exam-taking/routes', 'integration/exam-taking/hooks'), t('integration/exam-taking/save', 'integration/log-error')]),
('4.39-request-error-logs-address', 4, 'an error of a request logs the whole address with its values', [
  ('src/instrumentation.ts', "console.error(`The error was in the ${context.routeType} ${context.routePath} (${request.method})`)", "console.error(`The error was in the ${context.routeType} ${request.path} (${request.method})`)")], [LOG, LOG2]),
('4.40-arabic-digits-stay', 4, 'a long number in Arabic digits stays in an audit entry', [
  (ch, "const LONG_NUMBER = /\\p{Nd}{7,}|", "const LONG_NUMBER = /\\d{7,}|")], [CHG, CHG2]),
('4.41-spaced-phone-stays', 4, 'a phone number with spaces or dashes stays in an audit entry', [
  (ch, "|(?:\\+[\\s-]?\\p{Nd}|[0\\u0660\\u06F0])(?:[\\s-]?\\p{Nd}){8,}/gu", "/gu")], [CHG, CHG2]),
('4.42-admin-whole-id', 4, 'a new admin is stored with the whole ID number in the field of the last 4 digits', [
  ('src/lib/accounts/create-admin.ts', "idNumberLast4: extractLast4Digits(idNumber),", "idNumberLast4: idNumber,")], [ADM]),
('4.43-admin-audit-phone', 4, 'the audit entry of a new admin has the phone number', [
  ('src/lib/accounts/create-admin.ts', "{ accountId: id, name: fullName, role: 'ADMIN' }", "{ accountId: id, name: fullName, role: 'ADMIN', phoneNumber }")], [ADM]),
('4.44-numbers-in-nested-details', 4, 'long numbers are hidden only at the top of an audit entry, not inside old, new and the warnings', [
  (ch, "JSON.parse(JSON.stringify(details), (_key, value) => (typeof value === 'string' && !ID.test(value) ? hideNumbers(value) : value))",
       "Object.fromEntries(Object.entries(details).map(([key, value]) => [key, typeof value === 'string' && !ID.test(value) ? hideNumbers(value) : value])) as Prisma.InputJsonObject")], [CHG, CHG2]),
('5.15-attempt-list-last4', 5, 'the attempt list gives a teacher the last 4 digits of the ID number', [
  (er, "SELECT l.*, u.full_name, k.name AS class_name,", "SELECT l.*, u.full_name, u.id_number_last4, k.name AS class_name,"),
  (er, "s.full_name AS \"fullName\", s.class_id AS \"classId\",", "s.full_name AS \"fullName\", s.id_number_last4 AS \"idLast4\", s.class_id AS \"classId\",")], [STAFF, STAFF2]),
('6.16-logout-keeps-cookie', 6, 'a logout leaves the session cookie in the browser', [
  ('src/app/actions/auth.ts', "  await clearSessionCookie()\n", "")], [SESS, t('integration/permissions')]),
]
