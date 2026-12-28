exec(open('scripts/mutation-secrecy/common.py').read())
ev = q + 'exam-view.ts'; ar = 'src/lib/exams/attempt-rules.ts'; at = 'src/lib/exams/attempts.ts'; sub = 'src/lib/grades/subject.ts'
sv = 'src/lib/grades/student-view.ts'; gf = q + 'grade-facts.ts'
SEC = t('integration/exam-taking/secrecy', 'integration/exams/secrecy')
ETALL = t('integration/exam-taking/', 'unit/exam-taking', 'unit/answer-secrecy', 'unit/components/exam-screen')
GU = t('unit/grades', 'integration/grades/secrecy')
GI = t('integration/grades/pages-student', 'integration/grades/facts', 'integration/grades/release', 'integration/grades/calculation')
B = [
('1.01-view-correct-key', 1, 'studentQuestions() also returns the correct key', [
  (ev, "questionVersion: { select: { text: true, options: true, optionKeys: true } } },", "questionVersion: { select: { text: true, options: true, optionKeys: true, answerKey: { select: { correctKey: true } } } } },"),
  (ev, "questionVersion: { text, options, optionKeys } }) => ({\n    id,", "questionVersion: { text, options, optionKeys, answerKey } }) => ({\n    id, right: answerKey?.correctKey,")],
  [SEC, t('unit/answer-secrecy'), ETALL]),
('1.02-view-key-is-place', 1, 'the key of an option is its place in the bank', [(ev, "key: optionKeys[i]", "key: i + 1")], [SEC, ETALL]),
('1.03-view-position', 1, 'studentQuestions() also returns the position in the exam', [
  (ev, "select: { id: true, points: true, questionVersion", "select: { id: true, position: true, points: true, questionVersion"),
  (ev, "rows.map(({ id, points, questionVersion", "rows.map(({ id, position, points, questionVersion"),
  (ev, "    id,\n    text,", "    id, position,\n    text,")], [SEC, ETALL]),
('1.04-options-not-shuffled', 1, 'the options of a shuffled exam keep the order of the bank', [(ar, ".sort((a, b) => (a.at < b.at ? -1 : 1))", ".sort(() => 0)")], [SEC, ETALL]),
('1.05-questions-in-exam-order', 1, 'the questions of an attempt come in the order of the exam', [(ar, ".sort((a, b) => placeOf(a) - placeOf(b) || a.addedAt.getTime() - b.addedAt.getTime() || (a.id < b.id ? -1 : 1))", ".sort(() => 0)")], [SEC, ETALL]),
('1.06-added-in-exam-order', 1, 'questions added at the same moment come in the order of the exam', [(ar, "|| (a.id < b.id ? -1 : 1))", "|| 0)")], [SEC, ETALL]),
('1.07-points-while-running', 1, 'examResultsOf() gives the points of an attempt that still runs', [(q + 'exam-points.ts', "CASE WHEN c.ends_at <= ${now}::timestamptz THEN trim_scale(COALESCE(r.points, 0))::text END AS points", "trim_scale(COALESCE(r.points, 0))::text AS points")],
  [t('integration/exam-taking/results', 'integration/exam-taking/secrecy', 'integration/grades/facts'), t('integration/exam-taking/', 'integration/grades/')]),
('1.08-state-visible-by-release', 1, 'the state VISIBLE comes with the release, also while the own makeup exam is open', [(q + 'own-exams.ts', "WHEN o.visible THEN 'VISIBLE'", "WHEN o.released THEN 'VISIBLE'")],
  [t('integration/exam-taking/own-exams', 'integration/exam-taking/results', 'integration/exam-taking/exam-page', 'integration/exam-taking/list-pages'), ETALL]),
('1.09-admin-grade-shown-early', 1, 'an admin grade of an exam is shown before the exam is released', [(sub, "const visible = part.exam ? part.exam.released && e.results.get(part.key)?.visible !== false : false", "const visible = part.exam ? true : false")], [GU, GI]),
('1.10-admin-grade-own-makeup', 1, 'an admin grade is shown while the own makeup exam is open', [(sub, "part.exam.released && e.results.get(part.key)?.visible !== false", "part.exam.released")], [GU, GI]),
('1.11-result-not-visible-used', 1, 'resultNow() uses a result that is not visible yet', [(sub, "const usable = r !== undefined && r.visible && compare(r.total, ZERO) > 0", "const usable = r !== undefined && compare(r.total, ZERO) > 0")], [GU, GI]),
('1.12-used-points-shown', 1, 'the written-down points of a release are always shown', [(sub, "shown: e.results.get(part.key)?.visible ?? false,", "shown: true,")], [GU, GI]),
('1.13-shown-without', 1, 'shownGrade() returns the result behind a hidden admin grade also when it is hidden', [(sub, "return without?.shown ? without : null", "return without")], [GU, GI]),
('1.14-total-before-final', 1, 'a student gets the total of all parts before the grade is final', [(sv, "grade: g.final ? totalText(g, e.offering.passMark) : partialText(parts),", "grade: totalText(g, e.offering.passMark),")], [GU, GI]),
('1.15-final-without-release', 1, 'a complete grade is final without a release', [(sub, "const final = complete && e.releasedAt !== null && !e.endedOn && !e.mistake", "const final = complete && !e.endedOn && !e.mistake")], [GU, GI]),
('1.16-ended-release-counts', 1, 'a release that admin ended still counts', [(gf, "LEFT JOIN grade_releases r ON r.enrollment_id = e.id AND r.ended_at IS NULL", "LEFT JOIN grade_releases r ON r.enrollment_id = e.id")],
  [t('integration/grades/release', 'integration/grades/facts', 'integration/grades/secrecy', 'integration/grades/pages-student'), t('integration/grades/')]),
('1.17-exam-fact-released', 1, 'every exam counts as released in the grade facts', [(gf, "${isReleased(now)} AS released, e.ends_at AS \"endsAt\"", "true AS released, e.ends_at AS \"endsAt\"")],
  [t('integration/grades/facts', 'integration/grades/secrecy', 'integration/grades/pages-student', 'integration/grades/admin-grade'), t('integration/grades/')]),
('1.18-passed-before-final', 1, 'passed or failed is calculated before the grade is final', [(sub, "passed: final ? compare(value, whole(e.offering.passMark)) >= 0 : null,", "passed: compare(value, whole(e.offering.passMark)) >= 0,")], [GU, GI]),
('2.01-open-after-end', 2, 'the page of an ended attempt gets the questions and answers again', [(at, "    if (over) return { success: true, data: over }\n    const page", "    const page")],
  [t('integration/exam-taking/secrecy', 'integration/exam-taking/save', 'integration/exam-taking/routes'), ETALL]),
('2.02-questions-with-every-save', 2, 'every save answers with the questions (the tag is ignored)', [(at, "  if (tag === seenTag) return state\n", "")],
  [t('integration/exam-taking/save', 'integration/exam-taking/secrecy'), ETALL]),
('2.03-cancelled-open', 2, 'the page of a cancelled exam still gets the questions', [(at, "    if (over) return { success: true, data: over }\n    const page", "    if (over && over.state !== 'CANCELLED') return { success: true, data: over }\n    const page")],
  [t('integration/exam-taking/save', 'integration/exam-taking/secrecy'), ETALL]),
]
