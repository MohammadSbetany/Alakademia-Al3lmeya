"""The second calculation of the names (Requirement 2) and of what is ready (Requirement 1). Written from the requirements only.
It takes the order of sources from the second calculation of `grades` and shares no code with the site."""
import json, pathlib, sys

source = (pathlib.Path(__file__).parents[2] / 'grades/helpers/second_calculation.py').read_text()
exec(source[:source.index('def show(')])
users = {u['id']: u for u in table('users')}

def counts(en, exam):
    if total_points[exam['id']] == 0: return False                                     # 2.2
    g = in_use(en, exam)
    if g is None or g[6]: return False
    if own_makeup_open(exam, en['student_id']) and g[0] != 'ADMIN': return False       # 2.8
    return g[1] == g[2]

expected, seen = {}, Counter()
for exam in exams.values():
    if exam['type'] not in ('MIDTERM', 'FINAL') or not results_out(exam): continue
    offering = exam['offering_id']
    mine = [e for e in enrollments.values() if e['offering_id'] == offering and not e['ended_on'] and not bad(e)]
    served = {c for c, ls in links.items() for l in ls if l['offering_id'] == offering and not l['removed_at']}
    lists = {c: [] for c in served | {memberships[e['membership_id']]['class_id'] for e in mine}}
    for e in mine:
        user = users[e['student_id']]
        if not counts(e, exam): continue
        if user['deactivated_at']: seen['deactivated'] += 1; continue
        lists[memberships[e['membership_id']]['class_id']].append(user['full_name'])
        seen['names'] += 1; seen['names ' + in_use(e, exam)[0]] += 1
    open_ones = {m['student_id'] for m in makeups[exam['id']] if when(m['ends_at']) > NOW}
    expected[exam['id']] = dict(openMakeups=len(open_ones), classes={c: sorted(names) for c, names in lists.items()})
    seen['exams'] += 1; seen['messages'] += len(lists); seen['empty'] += sum(not names for names in lists.values())
    seen['single classes'] += len(lists.keys() - served); seen['open makeups'] += len(open_ones)

got = json.load(open(dump_file))
wrong = [k for k in expected.keys() | got.keys() if expected.get(k) != got.get(k)]
print(json.dumps(dict(seen, different=len(wrong))))
for k in wrong[:3]: print(k, expected.get(k), got.get(k), file=sys.stderr)
sys.exit(1 if wrong else 0)
