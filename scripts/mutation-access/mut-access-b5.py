U=['--project','unit','tests/unit/grades','tests/unit/lectures','tests/unit/security','tests/unit/auth','tests/unit/exams','tests/unit/exam-taking','tests/unit/answer-secrecy.test.ts','tests/unit/practice']; I=['--project','integration']
def u(*f): return U+['tests/unit/'+x for x in f]
def i(*f): return I+['tests/integration/'+x for x in f]
SES=i('session.test','permissions.test','login.test','account-')
ET=[i('exam-taking/permission-matrix','exam-taking/secrecy','exam-taking/own-exams','exam-taking/start','exam-taking/save','exam-taking/results','exam-taking/staff'),i('exam-taking'),i('exams','practice','grades')]
STAFF=[i('exam-taking/staff','exam-taking/permission-matrix','exam-taking/results'),i('exam-taking'),i('exams','grades')]
REL=[i('exams/release','exam-taking/results','exam-taking/own-exams','exam-taking/secrecy','grades/release','grades/secrecy','practice/secrecy'),i('exams','exam-taking','grades','practice')]
ALLA=i('academics','accounts','session','permissions')
s='src/lib/db/queries/'
YO=[i('grades/release','grades/pages-release','grades/waiting-results','grades/automatic'),i('grades')]
FU=[i('exams/lists','exams/pages-lists'),i('exams','grades/release')]
B=[
('V1-deactivated-teacher',[(s+'exam-results.ts',"${teacherId === null ? Prisma.sql`u.deactivated_at IS NOT NULL` : Prisma.sql`false`} AS deactivated","u.deactivated_at IS NOT NULL AS deactivated")],STAFF),
('V2-followup-released',[(s+'exam-pages.ts',"\n  AND NOT ${allReleased})`",")`")],FU),
('V3-followup-ended-release',[(s+'exam-pages.ts',"r.enrollment_id = n.id AND r.ended_at IS NULL","r.enrollment_id = n.id")],FU),
('V4-followup-left',[(s+'exam-pages.ts',"WHERE n.offering_id = o.id AND n.ended_on IS NULL AND cm.mistake_action_id IS NULL\n), false)","WHERE n.offering_id = o.id AND cm.mistake_action_id IS NULL\n), false)")],FU),
('V5-followup-other-offering',[(s+'exam-pages.ts',"WHERE n.offering_id = o.id AND n.ended_on IS NULL AND cm.mistake_action_id IS NULL\n), false)","WHERE n.ended_on IS NULL AND cm.mistake_action_id IS NULL\n), false)")],FU),
('V6-outcome-enrollments',[(s+'year-outcome.ts',"where: { id: { in: enrollmentIds } }","where: {}")],YO),
('V7-outcome-waiting-all',[(s+'academic-lists.ts',"FROM ${waiting(true)} AND u.id = ANY(${studentIds}::uuid[])`","FROM ${waiting(true)} AND ${studentIds}::uuid[] IS NOT NULL`")],YO),
('V8-outcome-undecided-all',[(s+'grade-lists.ts',"${among ? Prisma.sql`AND u.id = ANY(${among}::uuid[])` : Prisma.empty}","")],YO),
('V9-outcome-by-admin',[(s+'year-outcome.ts',"endedOn: null, startAction: { recordedById: null } }","endedOn: null }")],YO),
('V10-outcome-since',[(s+'year-outcome.ts',"openedAt: { gte: since }, ","")],YO),
('V11-outcome-mistake',[(s+'year-outcome.ts',"kind: 'MAIN', mistakeActionId: null }","kind: 'MAIN' }")],YO),
('V12-outcome-sent-twice',[('src/app/actions/grade-release.ts',"if (released === 0) return { success: true, data: { released, year: null } } // Sent twice","")],YO),
]
