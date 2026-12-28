exec(open('scripts/mutation-secrecy/common.py').read())
# The rules of the release once more, the start before the time, and the 24 hours of a practice result
er = q + 'exam-results.ts'; ep = q + 'exam-points.ts'; rel = q + 'exam-release.ts'; oe = q + 'own-exams.ts'
at = 'src/lib/exams/attempts.ts'; pe = q + 'practice-exams.ts'; pr = q + 'practice-results.ts'
RES = t('integration/exam-taking/results', 'integration/exam-taking/secrecy', 'integration/exam-taking/exam-page')
REL = t('integration/exams/release', 'integration/exam-taking/own-exams', 'integration/grades/release')
REL2 = t('integration/exams/', 'integration/exam-taking/', 'integration/ready-results/state', 'integration/grades/student-view', 'integration/grades/pages-student')
START = t('integration/exam-taking/start', 'integration/exam-taking/own-exams', 'integration/exam-taking/exam-page')
ETALL = t('integration/exam-taking/', 'unit/exam-taking', 'unit/answer-secrecy', 'unit/components/exam-screen')
PRA = t('integration/practice/state', 'integration/practice/secrecy', 'integration/practice/pages', 'integration/practice/reports')
PRA2 = t('integration/practice/', 'unit/practice', 'unit/components/practice-result') + ['-t', '^(?!.*built site)']
B = [
('1.32-result-without-visible', 1, 'studentResult() gives the points and the correct answers without the check that they are visible', [
  (er, "if (!result?.visible || result.kind === 'RUNNING') return null", "if (!result || result.kind === 'RUNNING') return null")], [RES, ETALL]),
('1.33-result-while-running', 1, 'studentResult() gives the correct answers while the counting attempt still runs', [
  (er, "if (!result?.visible || result.kind === 'RUNNING') return null", "if (!result?.visible) return null")], [RES, ETALL]),
('1.34-points-always-visible', 1, 'examResultsOf() says of every result that the student may see it', [
  (ep, "${isVisibleTo(Prisma.sql`p.student_id`, now)} AS visible", "true AS visible")], [RES, REL2]),
('1.35-release-with-open-makeup', 1, 'an exam is released while a makeup exam of another student is still open', [
  (rel, "WHERE m.exam_id = e.id AND m.withdrawn_at IS NULL AND m.ends_at > ${now}::timestamptz", "WHERE m.exam_id = e.id AND m.withdrawn_at IS NULL AND m.ends_at > ${now}::timestamptz AND false")], [REL, REL2]),
('1.36-release-with-open-request', 1, 'an exam is released while a makeup request has no decision', [
  (rel, "r.decision IS NULL)\n)`", "r.decision IS NULL AND false)\n)`")], [REL, REL2]),
('1.37-visible-with-own-makeup', 1, 'a student sees the results of a released exam while the own makeup exam is open', [
  (rel, "WHERE m.exam_id = e.id AND m.student_id = ${student}::uuid", "WHERE m.exam_id = e.id AND m.student_id = ${student}::uuid AND false")], [REL, REL2]),
('1.38-cancelled-stays-released', 1, 'a cancelled exam that was released still counts as released', [
  (rel, "e.published_at IS NOT NULL AND e.cancelled_at IS NULL AND (e.released_at IS NOT NULL OR", "e.published_at IS NOT NULL AND (e.released_at IS NOT NULL OR")], [REL, REL2]),
('1.39-results-visible-always', 1, 'resultsVisible() says yes for every exam', [
  (rel, "return rows[0]?.visible ?? false", "return true")], [REL, REL2]),
('2.11-own-exams-with-drafts', 2, 'the own exams of a student include a draft, so it can be opened and started', [
  (oe, "WHERE ${only} AND e.published_at IS NOT NULL AND (${orCancelled}", "WHERE ${only} AND (${orCancelled}")], [START, ETALL]),
('2.12-open-before-start', 2, 'an own exam counts as open before its start', [
  (oe, "const isOpen = (now: Date) => Prisma.sql`(o.starts_at <= ${now}::timestamptz AND o.ends_at > ${now}::timestamptz)`", "const isOpen = (now: Date) => Prisma.sql`(o.ends_at > ${now}::timestamptz)`")], [START, ETALL]),
('2.13-start-without-time-check', 2, 'the start of an attempt does not look at the start time itself', [
  (at, "if (own.startsAt > input.arrivedAt) {", "if (own.startsAt > input.arrivedAt && false) {")], [START, ETALL]),
('2.14-start-before-time', 2, 'an attempt can start before the start of the exam (both checks)', [
  (oe, "const isOpen = (now: Date) => Prisma.sql`(o.starts_at <= ${now}::timestamptz AND o.ends_at > ${now}::timestamptz)`", "const isOpen = (now: Date) => Prisma.sql`(o.ends_at > ${now}::timestamptz)`"),
  (at, "if (own.startsAt > input.arrivedAt) {", "if (own.startsAt > input.arrivedAt && false) {")], [START, ETALL]),
('3.15-practice-answers-after-24h', 3, 'the questions and answers of a practice result stay after 24 hours', [
  (pe, "details: !timeIsOver(row.submittedAt, now)", "details: true")], [PRA, PRA2]),
('5.28-reported-by-anyone', 5, 'the practice result says "reported" when another student reported the question', [
  (pr, "WHERE r.student_id = ${studentId}::uuid AND r.question_id = p.question_id AND r.version = p.version", "WHERE r.question_id = p.question_id AND r.version = p.version")], [PRA, PRA2]),
]
