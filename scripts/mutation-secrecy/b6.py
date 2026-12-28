exec(open('scripts/mutation-secrecy/common.py').read())
# Breaks of the earlier batches again, without the tests that need a built site (they failed without any break), and three new ones
NOBUILT = ['-t', '^(?!.*built site)']
sr = q + 'semester-recitations.ts'; gp = q + 'grade-pages.ts'
PRA1 = t('integration/practice/create', 'integration/practice/secrecy', 'integration/exams/practice')
PRA2 = t('integration/practice/', 'unit/practice', 'unit/components/practice-screen', 'unit/components/practice-result', 'unit/answer-secrecy') + NOBUILT
LOG = t('integration/log-error', 'unit/security')
LOG2 = t('integration/operations/start-checks', 'integration/operations/alarms', 'integration/login') + NOBUILT
REC = t('integration/grades/pages-recitations', 'integration/grades/recitations', 'integration/grades/page-queries')
REC2 = t('integration/grades/pages-teacher', 'integration/grades/permissions', 'integration/grades/views')
STAFF = t('integration/exam-taking/staff', 'integration/exam-taking/staff-pages')
B = [
('1.24r-proxy-cache', 1, 'the proxy does not add Cache-Control: private, no-store (again, without the built site)', [
  ('src/proxy.ts', "  response.headers.set('Cache-Control', 'private, no-store')\n", "")], [t('unit/security'), t('integration/permissions')]),
('3.12r-exam-questions-first', 3, 'practice picks the questions of exams first (again, without the built site)', [
  (q + 'practice-questions.ts', "ORDER BY random() LIMIT ${count}", "ORDER BY (SELECT count(*) FROM exam_questions x WHERE x.question_id = questions.id) DESC, random() LIMIT ${count}")], [PRA1, PRA2]),
('3.14r-report-answers-bank-id', 3, 'the answer to a report of a practice question has the ID of the question in the bank (again, without the built site)', [
  ('src/lib/practice/reports.ts', "await recordChange(c, [{ action: 'question_reported', details }])\n    return DONE", "await recordChange(c, [{ action: 'question_reported', details }])\n    return { success: true, data: details as never }")],
  [t('integration/practice/reports', 'integration/practice/secrecy', 'integration/practice/pages-reports'), PRA2]),
('4.36r-log-not-protected', 4, 'the log of the server is not protected in production (again, without the built site)', [
  ('src/instrumentation-node.ts', "if (process.env.NODE_ENV === 'production') hideErrorDetails(console)", "if (process.env.NODE_ENV === 'never') hideErrorDetails(console)")], [LOG, LOG2]),
('4.39r-request-error-logs-address', 4, 'an error of a request logs the whole address with its values (again, without the built site)', [
  ('src/instrumentation.ts', "console.error(`The error was in the ${context.routeType} ${context.routePath} (${request.method})`)", "console.error(`The error was in the ${context.routeType} ${request.path} (${request.method})`)")], [LOG, LOG2]),
('6.19r-proxy-logs-cookie', 6, 'the proxy logs the address and the cookies of a refused form (again, with the new unit test)', [
  ('src/proxy.ts', "logOnceAMinute('A form was refused: its Origin header is not the address of the site')", "console.error(`A form was refused: ${request.url} ${request.headers.get('cookie')}`)")], [t('unit/security')]),
('5.25-teacher-recitation-recorded-by', 5, 'the semester recitations of a teacher page have the whole row, with the person who recorded it', [
  (sr, "select: { studentId: true, hizbNumbers: true, result: true, recitedOn: true },", "select: { studentId: true, hizbNumbers: true, result: true, recitedOn: true, recordedById: true },"),
  (gp, "recorded: result ? { hizb: result.hizb, result: result.result, recitedOn: result.recitedOn } : null }", "recorded: result ?? null }")], [REC, REC2]),
('5.26-intro-answers-while-running', 5, 'admin gets the answers before the exam of an attempt that still runs', [
  ('src/lib/exams/attempt-views.ts', "const intro = viewer.role === 'ADMIN' && attempt.endedAt ? await introAnswersOf(db, id) : []", "const intro = viewer.role === 'ADMIN' ? await introAnswersOf(db, id) : []")], [STAFF, t('integration/exam-taking/permission-matrix')]),
('5.27-later-mistake-class', 5, 'the class page of a student says "moved" for a later class that was a mistake', [
  (q + 'student-grades.ts', "const view: StudentSubject | null = e.mistake ? studentSubject({ ...e, mistake: false }) : { state: 'MOVED' }", "const view: StudentSubject | null = { state: 'MOVED' }")],
  [t('integration/grades/pages-student', 'integration/grades/views'), t('integration/grades/page-queries', 'integration/academics/pages-student')]),
]
