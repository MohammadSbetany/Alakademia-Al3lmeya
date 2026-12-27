"""The second calculation of the names (Requirement 2) and of what is ready (Requirement 1). Written from the requirements only.
It takes the order of sources from the second calculation of `grades` and shares no code with the site."""
import json, sys
source = open('tests/grades/second_calculation.py').read()
exec(source[:source.index('def show(')])
subjects = {s['id']: s for s in table('subjects')}
users = {u['id']: u for u in table('users')}

def counts(en, exam):
    if total_points[exam['id']] == 0: return False                                    # 2.2
    g = in_use(en, exam)
    if g is None or g[6]: return False
    if own_makeup_open(exam, en['student_id']) and g[0] != 'ADMIN': return False       # 2.8
    return g[1] == g[2]

expected = {}
for exam in exams.values():
    if exam['type'] not in ('MIDTERM', 'FINAL') or not results_out(exam): continue
    offering = exam['offering_id']
    mine = [e for e in enrollments.values() if e['offering_id'] == offering and not e['ended_on'] and not bad(e)]
    served = {c for c, ls in links.items() for l in ls if l['offering_id'] == offering and not l['removed_at']}
    all_classes = served | {memberships[e['membership_id']]['class_id'] for e in mine}
    open_ones = {m['student_id'] for m in makeups[exam['id']] if when(m['ends_at']) > NOW}
    expected[exam['id']] = dict(openMakeups=len(open_ones), classes={c: sorted(
        users[e['student_id']]['full_name'] for e in mine if memberships[e['membership_id']]['class_id'] == c and not users[e['student_id']]['deactivated_at'] and counts(e, exam)) for c in all_classes})

got = json.load(open(dump_file))
wrong = [k for k in expected.keys() | got.keys() if expected.get(k) != got.get(k)]
lists = [n for e in expected.values() for n in e['classes'].values()]
print(f"{len(expected)} ready exams, {len(lists)} messages, {sum(map(len, lists))} names, {sum(not n for n in lists)} empty, {sum(e['openMakeups'] for e in expected.values())} open makeups, {len(wrong)} different")
for k in wrong[:5]: print(k, expected.get(k), got.get(k))
sys.exit(1 if wrong else 0)
