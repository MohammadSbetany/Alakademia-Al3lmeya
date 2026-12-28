U=['--project','unit','tests/unit/grades','tests/unit/lectures','tests/unit/security','tests/unit/auth','tests/unit/books']; I=['--project','integration']
def u(*f): return U+['tests/unit/'+x for x in f]
def i(*f): return I+['tests/integration/'+x for x in f]
SES=i('session.test','permissions.test','login.test','account-')
ET=[i('exam-taking/permission-matrix','exam-taking/secrecy','exam-taking/own-exams','exam-taking/start','exam-taking/save','exam-taking/results','exam-taking/staff'),i('exam-taking'),i('exams','practice','grades')]
STAFF=[i('exam-taking/staff','exam-taking/permission-matrix','exam-taking/results'),i('exam-taking'),i('exams','grades')]
REL=[i('exams/release','exam-taking/results','exam-taking/own-exams','exam-taking/secrecy','grades/release','grades/secrecy','practice/secrecy'),i('exams','exam-taking','grades','practice')]
ALLA=i('academics','accounts','session','permissions')
s='src/lib/db/queries/'
SG=[i('grades/secrecy','grades/pages-student','exams/requests','exam-taking/exam-page','exam-taking/permission-matrix'),i('grades','exam-taking','exams')]
AC=[i('academics/views','academics/pages-student.test','academics/authorize'),i('academics','grades')]
sg=s+'student-grades.ts'
B=[
('N1-login-inactive',[('src/lib/auth/login-user.ts',"      if (!user.active) return { userId: user.id, result: INACTIVE }\n","")],[SES]),
('N2-login-phone-only',[(s+'users.ts',"WHERE phone_number = ${phoneNumber} AND id_number_hmac = ${idNumberHmac} FOR NO KEY UPDATE","WHERE phone_number = ${phoneNumber} FOR NO KEY UPDATE")],[SES]),
('N3-user-with-phone',[(s+'sessions.ts',"select: { user: { select: { id: true, fullName: true, role: true } } }","select: { user: { select: { id: true, fullName: true, role: true, phoneNumber: true } } }")],[SES,U]),
('N4-account-raw-last4',[('src/lib/accounts/list-accounts.ts',"return { ...user, maskedIdNumber","return { ...user, idNumberLast4, maskedIdNumber")],[SES,U]),
('N5-exceptToken',[('src/lib/auth/session.ts',"exceptToken && hashToken(exceptToken))","undefined)")],[SES]),
('N6-last4-in-class',[('src/lib/academics/views.ts',"idLast4: shared ? idNumberLast4 : undefined","idLast4: idNumberLast4")],AC),
('D1-gradesInClass-mistake',[(sg,"m.class.id === classId && !m.mistakeActionId)","m.class.id === classId)")],SG),
('D2-facts-student',[(s+'grade-facts.ts',"where: { studentId: { in: studentIds } }, select: { id: true }, orderBy","where: {}, select: { id: true }, orderBy")],SG),
('D3-own-recitations',[(s+'semester-recitations.ts',"where: { studentId, cancelledAt: null },\n    orderBy: { academicYear: { startDate: 'desc' } },","where: { cancelledAt: null },\n    orderBy: { academicYear: { startDate: 'desc' } },")],SG),
('D4-own-recitations-cancelled',[(s+'semester-recitations.ts',"where: { studentId, cancelledAt: null },\n    orderBy: { academicYear: { startDate: 'desc' } },","where: { studentId },\n    orderBy: { academicYear: { startDate: 'desc' } },")],SG),
('D5-ownRequest-student',[(s+'makeups.ts',"where: { examId, studentId, exam: { publishedAt: { not: null }, cancelledAt: null } }","where: { examId, exam: { publishedAt: { not: null }, cancelledAt: null } }")],SG),
('D6-ownRequest-cancelled',[(s+'makeups.ts',"where: { examId, studentId, exam: { publishedAt: { not: null }, cancelledAt: null } }","where: { examId, studentId }")],SG),
('D7-gradesInClass-later-mistake',[(sg,"e.mistake ? studentSubject({ ...e, mistake: false }) : { state: 'MOVED' }","{ state: 'MOVED' }")],SG),
('D8-shownMembership-mistake',[('src/lib/academics/rules.ts',"s.memberships.filter((m) => m.class.id === classId && !m.mistakeActionId)\n  return all.find(isOpen)","s.memberships.filter((m) => m.class.id === classId)\n  return all.find(isOpen)")],AC),
('D9-questions-dropped',[(s+'exam-view.ts',"where: { examId, state: 'IN' }","where: { examId }")],[i('exam-taking'),i('exams')]),
('H1-origin',[('src/lib/security/origin.ts',"return origin !== null && URL.parse(origin)?.host === host","return true")],[U,i('exam-taking/routes','lectures/route','books/upload-routes')]),
('H2-page-count',[('src/app/api/books/files/[fileId]/pages/[page]/route.ts',"return input.data.page <= access.file.pageCount ? input.data : problem('forbidden')","return input.data")],[i('books/page-route','books/attacks'),i('books')]),
('H3-page-access',[('src/app/api/books/files/[fileId]/pages/[page]/route.ts',"  if (!access.ok) return problem(access.reason)\n  return input.data.page <= access.file.pageCount ? input.data : problem('forbidden')","  return !access.ok || input.data.page <= access.file.pageCount ? input.data : problem('forbidden')")],[i('books/page-route','books/attacks'),i('books')]),
('H4-download-access',[('src/pages/api/books/files/[fileId]/download.ts',"    if (!access.ok) return refuse(access.reason)\n    await send(request, response, access.file)","    await send(request, response, access.ok ? access.file : { id: id.data, sizeBytes: 10 })")],[i('books/download'),i('books')]),
('H5-answers-second-auth',[('src/app/api/ready-results/[examId]/answers/route.ts',"  requireRole((await requireAuth()).user, ['ADMIN'])\n","")],[i('ready-results')]),
]
