exec(open('scripts/mutation-secrecy/common.py').read())
al = q + 'academic-lists.ts'; av = 'src/lib/academics/views.ts'; lv = 'src/lib/lectures/views.ts'; lp = q + 'lecture-pages.ts'
er = q + 'exam-results.ts'; ep = q + 'exam-pages.ts'; at = 'src/lib/exams/attempts.ts'; ar = 'src/lib/exams/attempt-rules.ts'
sv = 'src/lib/grades/student-view.ts'; stv = 'src/lib/grades/staff-view.ts'; avw = 'src/lib/exams/attempt-views.ts'
qb = q + 'question-bank.ts'; pr = q + 'practice-results.ts'; pq = q + 'practice-questions.ts'
page = 'src/app/exams/[id]/page.tsx'
ACT = t('integration/academics/pages-teacher', 'integration/academics/views', 'integration/academics/student-search')
ACT2 = t('integration/academics/access', 'integration/academics/permission-matrix', 'integration/academics/recitations', 'integration/grades/pages-recitations')
LEC = t('integration/lectures/views', 'integration/lectures/pages-teacher', 'integration/lectures/pages-record')
LEC2 = t('integration/lectures/permission-matrix', 'integration/lectures/records', 'integration/lectures/pages-queries', 'integration/lectures/saving')
STAFF = t('integration/exam-taking/staff', 'integration/exam-taking/staff-pages')
STAFF2 = t('integration/exam-taking/permission-matrix', 'integration/exam-taking/results')
SEC = t('integration/exam-taking/secrecy', 'integration/exams/secrecy')
ETALL = t('integration/exam-taking/', 'unit/exam-taking', 'unit/answer-secrecy', 'unit/components/exam-screen')
GU = t('unit/grades', 'integration/grades/secrecy')
GI = t('integration/grades/pages-student', 'integration/grades/facts', 'integration/grades/release', 'integration/grades/calculation')
GT = t('integration/grades/pages-teacher', 'integration/grades/views', 'integration/grades/admin-grade')
PRA = t('integration/practice/secrecy', 'integration/practice/pages', 'integration/practice/answer')
PRALL = t('integration/practice/', 'unit/practice', 'unit/components/practice-screen', 'unit/components/practice-result', 'unit/answer-secrecy', 'integration/exams/practice')
EXM = t('integration/exams/pages-makeups', 'integration/exams/makeups', 'integration/exams/pages-exam')
EXM2 = t('integration/exams/exam-page', 'integration/exams/access', 'integration/exams/permission-matrix', 'integration/exams/requests')
QB = t('integration/question-bank/queries', 'integration/question-bank/pages-teacher', 'integration/question-bank/pages')
QBO = t('integration/question-bank/operations', 'integration/audit-log')
RR = t('unit/ready-results', 'integration/ready-results/state', 'integration/ready-results/queries')
RR2 = t('integration/ready-results/')
B = [
# ---- 5: what a teacher sees of a student ----
('5.01-offering-students-phone', 5, 'the students of a teacher offering come with their phone number', [
  (al, "      membership: { select: { student: { select: { id: true, fullName: true } }, class: { select: { name: true } } } },\n    },\n    orderBy: [{ membership: { student: { fullName: 'asc' } } }, { studentId: 'asc' }],",
       "      membership: { select: { student: { select: { id: true, fullName: true, phoneNumber: true } }, class: { select: { name: true } } } },\n    },\n    orderBy: [{ membership: { student: { fullName: 'asc' } } }, { studentId: 'asc' }],"),
  (av, "      name: student.fullName,\n      className: c.name,", "      name: student.fullName, phone: student.phoneNumber,\n      className: c.name,")], [ACT, ACT2]),
('5.02-recitation-whole-entry', 5, 'a teacher and a student get the whole entry of the year 3 recitation (who entered it)', [
  (av, "return entry ? { result: entry.result, recitedOn: entry.recitedOn } : null", "return entry ?? null")], [ACT, ACT2]),
('5.03-lecture-rows-listed', 5, 'the attendance rows of a teacher say who left (listed)', [
  (lv, "rows: rows.map(({ studentId, name, className, status }): AttendanceRow => ({ id: studentId, name, className, status })),",
       "rows: rows.map(({ studentId, name, className, status, listed }) => ({ id: studentId, name, className, status, other: !listed })),")], [LEC, LEC2]),
('5.04-cancelled-lecture-rows', 5, 'a teacher gets the attendance of a cancelled lecture', [
  (lv, "const rows = found.state === 'CANCELLED' ? [] : await loadRecordable(db, id, false)", "const rows = await loadRecordable(db, id, false)")], [LEC, LEC2]),
('5.05-teacher-other-students', 5, 'a teacher gets the other students of the offering in a lecture', [
  (lv, ": await loadRecordable(db, id, false)", ": await loadRecordable(db, id, true)")], [LEC, LEC2]),
('5.06-attempts-deactivated', 5, 'the attempt list tells a teacher that an account is deactivated', [
  (er, "${teacherId === null ? Prisma.sql`u.deactivated_at IS NOT NULL` : Prisma.sql`false`} AS deactivated", "u.deactivated_at IS NOT NULL AS deactivated")], [STAFF, STAFF2]),
('5.07-attempt-student-phone', 5, 'the student of an attempt comes with the phone number', [
  (er, "SELECT u.full_name AS \"fullName\", k.name AS \"className\"", "SELECT u.full_name AS \"fullName\", u.phone_number AS phone, k.name AS \"className\"")], [STAFF, STAFF2]),
('5.08-removed-for-teacher', 5, 'a teacher gets the answers to questions that admin removed', [
  (er, "if (asking.teacherId === null) questions.push(", "questions.push(")], [STAFF, STAFF2]),
('5.09-bank-added-by', 5, 'a row of the bank says who added the question', [
  (qb, "q.hidden_at IS NOT NULL AS hidden, q.added_by_id = ${v.id}::uuid AS mine,", "q.hidden_at IS NOT NULL AS hidden, q.added_by_id AS \"addedById\", q.added_by_id = ${v.id}::uuid AS mine,")], [QB]),
('5.10-teacher-withdrawn-makeups', 5, 'a teacher sees withdrawn makeup exams', [
  (ep, "${isAdmin ? Prisma.empty : Prisma.sql`AND m.withdrawn_at IS NULL`}", "${Prisma.empty}")], [EXM, EXM2]),
('5.11-teacher-makeup-admin-part', 5, 'a teacher gets the admin part of a makeup exam (student ID)', [
  (ep, "admin: isAdmin ? { id, studentId, withdrawnAt, started: started.has(id) } : null,", "admin: { id, studentId, withdrawnAt, started: started.has(id) },")], [EXM, EXM2]),
('5.12-teacher-admin-grade', 5, 'a teacher sees an admin grade before the exam is released', [
  (stv, "const parts = g.parts.map((p) => (!p.exam || g.final ? p : withShownGrade(e, p)))", "const parts = g.parts")], [GU, GT]),
('5.13-teacher-intro-answers', 5, 'a teacher gets the answers to the questions before the exam', [
  (avw, "const intro = viewer.role === 'ADMIN' && attempt.endedAt ? await introAnswersOf(db, id) : []", "const intro = attempt.endedAt ? await introAnswersOf(db, id) : []")], [STAFF, STAFF2]),
('5.14-taught-student-phone', 5, 'the page of one student in an offering gets the phone number', [
  (lp, "membership: { select: { student: { select: { fullName: true } }, class: { select: { name: true } } } },\n      offering:", "membership: { select: { student: { select: { fullName: true, phoneNumber: true } }, class: { select: { name: true } } } },\n      offering:"),
  (lp, "    name: membership.student.fullName,", "    name: membership.student.fullName, phone: membership.student.phoneNumber,"),
  (lv, "    name, className, subject, semester,\n    counts:", "    ...student,\n    counts:")], [LEC, LEC2]),
# ---- 1 and 2 ----
('1.19-activities-before-final', 1, 'a student sees the activities grade before the subject grade is final', [
  (sv, "if (!p.exam) return e.endedOn ? p : without(p) // 8.9", "if (!p.exam) return p")], [GU, GI]),
('1.20-draft-exam-mentioned', 1, 'a student sees an additional exam that is still a draft', [
  (sv, "(p.exam!.published && !isLater(e, p))", "true")], [GU, GI]),
('1.21-full-marks-not-visible', 1, 'the full-marks message counts a result that the student does not see yet', [
  ('src/lib/ready-results/full-marks.ts', "return result.visible || grade.source === 'ADMIN' ? grade : null", "return grade")], [RR, RR2]),
('1.22-answers-pdf-cached', 1, 'the answers PDF may be stored by a cache (no private, no-store)', [
  ('src/app/api/ready-results/[examId]/answers/route.ts', "...PRIVATE_HEADERS, 'Content-Type': 'application/pdf',", "'Content-Type': 'application/pdf',")],
  [t('integration/ready-results/routes', 'integration/ready-results/answers', 'integration/ready-results/pdf'), RR2]),
('1.23-attempt-answer-cached', 1, 'the JSON answers of the exam routes have no Cache-Control: no-store', [
  ('src/lib/http/save-route.ts', "headers: { 'Cache-Control': 'no-store' },", "headers: {},")],
  [t('unit/http', 'integration/exam-taking/routes', 'integration/practice/route'), t('integration/lectures/route', 'integration/exam-taking/secrecy')]),
('1.24-proxy-cache', 1, 'the proxy does not add Cache-Control: private, no-store', [
  ('src/proxy.ts', "  response.headers.set('Cache-Control', 'private, no-store')\n", "")],
  [t('unit/security', 'unit/layout', 'unit/config'), t('integration/operations/check-deployment', 'integration/permissions')]),
('1.25-marks-cached', 1, 'the marks of the ready results may be stored by a cache', [
  ('src/app/api/ready-results/marks/route.ts', "{ headers: PRIVATE_HEADERS })\n}", "{})\n}")],
  [t('integration/ready-results/routes'), RR2]),
('2.04-submit-with-questions', 2, 'the answer to the hand-in still has the questions', [
  (at, "return { success: true, data: await ended(c, attempt.examId, 'SUBMITTED', endsAt) }", "return { success: true, data: { ...(await running(c, attempt, arrivedAt, null)), ...(await ended(c, attempt.examId, 'SUBMITTED', endsAt)) } }")],
  [t('integration/exam-taking/save', 'integration/exam-taking/secrecy', 'integration/exam-taking/routes'), ETALL]),
('2.05-tag-in-order', 2, 'the sign of the content is made in the order of the rows, not sorted', [
  (ar, "digest(lines.sort().join('\\n'))", "digest(lines.join('\\n'))")], [t('unit/exam-taking', 'integration/exam-taking/secrecy', 'integration/exam-taking/save'), ETALL]),
('2.06-page-reads-questions', 2, 'the page of an exam reads the questions before the start and gives them to the start button', [
  (page, "import { introForStudent } from '@/lib/db/queries/exam-intro'", "import { introForStudent } from '@/lib/db/queries/exam-intro'\nimport { studentQuestions } from '@/lib/db/queries/exam-view'"),
  (page, "          intro={intro}\n", "          intro={intro}\n          {...{ preview: await studentQuestions(db, examId) }}\n")],
  [t('unit/answer-secrecy'), t('integration/exam-taking/exam-page', 'integration/exam-taking/secrecy'), ETALL]),
# ---- 3 ----
('3.11-result-says-hidden', 3, 'the result of a practice exam says that a question is hidden now', [
  (pr, "SELECT k.correct_key AS correct, q.version <> p.version AS edited,", "SELECT k.correct_key AS correct, q.version <> p.version AS edited, q.hidden_at IS NOT NULL AS hidden,")], [PRA, PRALL]),
('3.12-exam-questions-first', 3, 'practice picks the questions of exams first', [
  (pq, "ORDER BY random() LIMIT ${count}", "ORDER BY (SELECT count(*) FROM exam_questions x WHERE x.question_id = questions.id) DESC, random() LIMIT ${count}")],
  [t('integration/practice/create', 'integration/practice/secrecy', 'integration/exams/practice'), PRALL]),
# ---- 4: texts and answers in the audit log ----
('4.26-audit-question-text', 4, 'the audit entry of a new question has its text and the correct key', [
  ('src/lib/question-bank/operations.ts', "action: 'question_created', details: { subjectId, questionId: id } }])", "action: 'question_created', details: { subjectId, questionId: id, text: stored.text, correctKey: stored.correctKey } }])")], [QBO, t('integration/question-bank/')]),
('4.27-audit-question-update-text', 4, 'the audit entry of an edited question has the new text', [
  ('src/lib/question-bank/operations.ts', "old: { version: now.version }, new: { version } }", "old: { version: now.version }, new: { version, text: stored.text, options: stored.options } }")], [QBO, t('integration/question-bank/', 'integration/exams/corrections')]),
('4.28-audit-makeup-reason', 4, 'the audit entry of a makeup request has the reason', [
  ('src/lib/exams/request-makeup.ts', "{ requestId, studentId }) // Never the reason (11.11)", "{ requestId, studentId, reason: reason.text })")],
  [t('integration/exams/requests', 'integration/exams/makeups'), EXM2]),
('4.29-audit-submit-choices', 4, 'the audit entry of a hand-in has the chosen answers', [
  (at, "details: idsOf(attempt) }])", "details: { ...idsOf(attempt), choices: wanted } }])")],
  [t('integration/exam-taking/save', 'integration/exam-taking/secrecy'), ETALL]),
('4.30-audit-import-texts', 4, 'the audit entry of an import has the texts of the questions', [
  ('src/lib/question-import/operations.ts', "details: { subjectId, importId: previewId, count: rows.length } },", "details: { subjectId, importId: previewId, count: rows.length, texts: rows.map((row) => row.text), keys: rows.map((row) => row.correctKey) } },")],
  [t('integration/question-import/operations'), t('integration/question-import/')]),
('4.31-teacher-search-in-address', 4, 'the search for a teacher (it can be a phone number) goes into the address', [
  ('src/app/actions/offerings.ts', "redirect(`/admin/offerings/${offeringId}`)\n}\n\nconst studentSearch", "redirect(`/admin/offerings/${offeringId}?search=${encodeURIComponent(search)}`)\n}\n\nconst studentSearch")],
  [t('integration/academics/pages-offering', 'integration/academics/student-search'), t('integration/academics/permission-matrix', 'integration/academics/access')]),
('4.32-student-search-in-address', 4, 'the search for students of a class (it can be a phone number) goes into the address', [
  ('src/app/actions/class-students.ts', "if (page > 1) redirect(list ? `/admin/classes/${classId}` : `/admin/classes/${classId}/students/add`)", "redirect((list ? `/admin/classes/${classId}` : `/admin/classes/${classId}/students/add`) + `?search=${encodeURIComponent(search)}`)")],
  [t('integration/academics/student-search', 'integration/academics/pages-classes'), t('integration/academics/permission-matrix', 'unit/components/student-picker')]),
('4.33-offering-search-in-address', 4, 'the name that a teacher searches for goes into the address', [
  ('src/app/actions/offerings.ts', "redirect(`/teacher/offerings/${offeringId}${classId ? `?class=${classId}` : ''}`)", "redirect(`/teacher/offerings/${offeringId}?search=${encodeURIComponent(search)}${classId ? `&class=${classId}` : ''}`)")],
  [t('integration/academics/pages-teacher', 'integration/academics/student-search'), t('integration/academics/permission-matrix')]),
('4.34-attempt-search-in-address', 4, 'the name in the search of the attempt list goes into the address', [
  ('src/app/actions/exams.ts', "redirect(attemptListPath(area, examId, { ...fields, page: undefined }))", "redirect(attemptListPath(area, examId, { ...fields, page: undefined }).replace('#', `?q=${encodeURIComponent(search)}#`))")],
  [t('integration/exam-taking/staff-pages'), t('integration/exams/permission-matrix', 'integration/exam-taking/staff')]),
# ---- 6 ----
('6.13-token-not-random', 6, 'a new token is the time, not random bytes', [
  ('src/lib/security/session-token.ts', "const random = randomBytes(16).toString('hex')", "const random = Math.floor(Date.now() / 1000).toString(16).padStart(32, '0')")],
  [t('unit/security'), t('integration/session', 'integration/login')]),
('6.14-any-token-is-own', 6, 'every 64 hex characters count as a token of the site', [
  ('src/lib/security/session-token.ts', "    timingSafeEqual(Buffer.from(token.slice(HALF)), Buffer.from(mark(token.slice(0, HALF))))", "    true")],
  [t('unit/security'), t('integration/session', 'integration/rate-limit')]),
('6.15-token-mark-id-key', 6, 'the mark of a token is made with the key of the ID numbers', [
  ('src/lib/security/session-token.ts', "createHmac('sha256', createHmac('sha256', siteSecrets().at(-1)!).update('session token').digest())", "createHmac('sha256', siteSecrets().at(-1)!)")],
  [t('unit/security'), t('integration/session', 'integration/operations/add-secret', 'integration/operations/other-secret')]),
]
