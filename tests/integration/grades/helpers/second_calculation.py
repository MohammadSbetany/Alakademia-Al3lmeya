"""The second calculation. Written from the requirements only: it reads the tables and shares no code with the site."""
import json, subprocess, sys
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from fractions import Fraction as F
from zoneinfo import ZoneInfo

# psql gets the database from the environment (PGHOST and so on), so no error here can show its address
dump_file, now_text = sys.argv[1:3]
NOW = datetime.fromisoformat(now_text.replace('Z', '+00:00'))
TODAY = NOW.astimezone(ZoneInfo('Asia/Hebron')).date().isoformat()

def table(name):
    out = subprocess.run(['psql', '-Atqc', f'SELECT row_to_json(t) FROM {name} t'], capture_output=True, text=True, check=True).stdout
    return [json.loads(l, parse_float=str, parse_int=str) for l in out.splitlines()]
def when(t): return datetime.fromisoformat(t) if t else None
def hebron(t): return when(t).astimezone(ZoneInfo('Asia/Hebron')).date().isoformat()

years = {y['id']: y for y in table('academic_years')}
offerings = {o['id']: o for o in table('offerings')}
exams = {e['id']: e for e in table('exams')}
classes = {c['id']: c for c in table('classes')}
memberships = {m['id']: m for m in table('class_memberships')}
enrollments = {e['id']: e for e in table('enrollments')}
mine_of = defaultdict(list)
for e in enrollments.values(): mine_of[e['student_id']].append(e)
links = defaultdict(list)
for l in table('class_subjects'): links[l['class_id']].append(l)
exams_of = defaultdict(list)
for e in exams.values():
    if e['type'] != 'DEMO' and not e['cancelled_at']: exams_of[e['offering_id']].append(e)
makeups = defaultdict(list)
withdrawn = set()
for m in table('exam_makeups'):
    if m['withdrawn_at']: withdrawn.add(m['id'])
    else: makeups[m['exam_id']].append(m)
undecided = {r['exam_id'] for r in table('makeup_requests') if not r['decision']}
keys = {(k['question_id'], k['number']): k['correct_key'] for k in table('answer_keys')}
questions = {q['id']: q for q in table('exam_questions') if q['state'] == 'IN'}
total_points = defaultdict(F)
for q in questions.values(): total_points[q['exam_id']] += F(q['points'])
points_of = defaultdict(F)
for a in table('exam_answers'):
    q = questions.get(a['exam_question_id'])
    if q and keys[(q['question_id'], q['version'])] == a['option_key']: points_of[a['attempt_id']] += F(q['points'])
attempts = defaultdict(list)
for a in table('exam_attempts'):
    if a['makeup_id'] not in withdrawn: attempts[(a['exam_id'], a['student_id'])].append(a)
entered, used, kept = {}, {}, {}
for g in sorted(table('entered_grades'), key=lambda g: int(g['number'])): entered[(g['enrollment_id'], g['exam_id'])] = g
for d in sorted(table('exam_result_decisions'), key=lambda d: int(d['number'])): (used if d['kind'] == 'USED' else kept)[(d['enrollment_id'], d['exam_id'])] = d
released = {r['enrollment_id'] for r in table('grade_releases') if not r['ended_at']}

def results_out(e):
    if not e['published_at'] or e['cancelled_at']: return False
    if e['released_at']: return True
    return when(e['ends_at']) + timedelta(hours=24) <= NOW and all(when(m['ends_at']) <= NOW for m in makeups[e['id']]) and e['id'] not in undecided
def own_makeup_open(e, student): return any(m['student_id'] == student and when(m['ends_at']) > NOW for m in makeups[e['id']])
def bad(e): return memberships[e['membership_id']]['mistake_action_id'] is not None

def in_use(en, exam):
    """3.1 -> (source, points, total, attempt, moved from, shown, missing). `exam` None: the activities"""
    exam_id = exam['id'] if exam else None
    visible = bool(exam) and results_out(exam) and not own_makeup_open(exam, en['student_id'])
    g = entered.get((en['id'], exam_id))
    if g and g['value'] is not None:
        return ('ADMIN' if exam else 'ACTIVITIES', F(g['value']), F(g['out_of']), None, None, visible, False)
    if exam and en['id'] in released and F(exam['percentage']) > 0:
        u = used.get((en['id'], exam_id))
        if u:
            source = 'MOVED' if u['moved_from_id'] else 'RESULT' if u['attempt_id'] else 'ZERO'
            return (source, F(u['points']), F(u['total']), u['attempt_id'], u['moved_from_id'], visible, source == 'ZERO')
    return without_admin(en, exam)
def without_admin(en, exam):
    visible = bool(exam) and results_out(exam) and not own_makeup_open(exam, en['student_id'])
    mine = attempts[(exam['id'], en['student_id'])] if exam else []
    full = total_points[exam['id']] if exam else 0
    if visible and full and mine:
        last = max(mine, key=lambda a: when(a['started_at']))
        if when(last['ends_at']) <= NOW: return ('RESULT', points_of[last['id']], full, last['id'], None, True, False)
    ends = hebron(exam['ends_at']) if exam and exam['ends_at'] else None
    if en['transferred_from_id'] and (not exam or exam['type'] != 'ADDITIONAL'):
        old = enrollments[en['transferred_from_id']]
        if not bad(old) and old['end_action_id'] == en['start_action_id']: # Otherwise the transfer was undone (8.7)
            old_exam = next((x for x in exams_of[old['offering_id']] if x['type'] == exam['type']), None) if exam else None
            if not exam or old_exam:
                g = in_use(old, old_exam)
                if g and (not g[6] or (ends and ends < en['started_on'])): return ('MOVED', g[1], g[2], None, old['id'], g[5], g[6])
    if exam and old_grade_comes(en, exam): return None
    if visible and full and not mine and en['started_on'] <= ends and not (en['ended_on'] and en['ended_on'] < ends):
        return ('ZERO', F(0), full, None, None, True, True)
    return None

def old_grade_comes(en, exam):
    """The student took this exam in the old class or still has a makeup exam there, and may not see the result yet"""
    if not en['transferred_from_id'] or exam['type'] == 'ADDITIONAL': return False
    old = enrollments[en['transferred_from_id']]
    if bad(old) or old['end_action_id'] != en['start_action_id']: return False
    for x in exams_of[old['offering_id']]:
        if x['type'] != exam['type']: continue
        took, waits = attempts[(x['id'], old['student_id'])], own_makeup_open(x, old['student_id'])
        runs = any(when(a['ends_at']) > NOW for a in took)
        return waits or (bool(took) and (runs or not results_out(x))) or old_grade_comes(old, x)
    return False

def went_on(en): return any(n['transferred_from_id'] == en['id'] and n['start_action_id'] == en['end_action_id'] and not bad(n) for n in mine_of[en['student_id']])

def show(value, maximum, pass_mark):
    if value == maximum: return trim(maximum)
    tenth = F(int(value * 10 + F(1, 2)), 10)
    if (value < maximum <= tenth) or (pass_mark is not None and value < pass_mark <= tenth): tenth = F(int(value * 10), 10)
    return trim(tenth)
def trim(x):
    t = f'{int(x)}.{int(x * 100) % 100:02d}'.rstrip('0').rstrip('.')
    return t
def text(x): return None if x is None else f'{x.numerator}/{x.denominator}'

def subject(en):
    o = offerings[en['offering_id']]
    parts, value, of, total, complete, pending = {}, F(0), F(0), F(0), True, []
    for exam in exams_of[o['id']] + [None]:
        share = F(exam['percentage'] if exam else o['activities_percentage'])
        g = in_use(en, exam)
        parts[exam['id'] if exam else 'activities'] = g and [g[0], text(g[1] / g[2] * share), g[5], g[6]]
        if share > 0:
            total += share
            if g: value += g[1] / g[2] * share; of += share
            else: complete = False
        # The grades of an old class still count after a transfer (8.1), without the additional exams (8.3)
        if exam and not bad(en) and (not en['ended_on'] or (went_on(en) and exam['type'] != 'ADDITIONAL')):
            admin = g is not None and g[0] == 'ADMIN'
            live = without_admin(en, exam)
            if live and (admin or (en['id'] in released and share > 0)):
                same = lambda d: d and (d['attempt_id'], d['moved_from_id'], F(d['points']), F(d['total'])) == (live[3], live[4], live[1], live[2])
                if not (live[6] if admin else same(used.get((en['id'], exam['id'])))) and not same(kept.get((en['id'], exam['id']))):
                    pending.append([exam['id'], live[0], text(live[1]), text(live[2])])
    complete = complete and total > 0
    pass_mark = int(years[o['academic_year_id']]['pass_mark'])
    final = complete and en['id'] in released and not en['ended_on'] and not bad(en)
    return dict(parts=parts, value=text(value), of=text(of), total=text(total), complete=complete, final=final, passed=value >= pass_mark if final else None,
                text=show(value, total if complete else of, pass_mark if final else None), pending=sorted(pending), exact=value)

def sem(o): return (years[o['academic_year_id']]['start_date'], 1 if o['semester'] == 'FIRST' else 2)
def over(en):
    m, o = memberships[en['membership_id']], offerings[en['offering_id']]
    y = years[o['academic_year_id']]
    return bool(m['result'] or m['ended_on'] or TODAY > y['semester1_end' if o['semester'] == 'FIRST' else 'semester2_end'])

def student(mine, my_members):
    graded = {e['id']: subject(e) for e in mine}
    alive = [e for e in mine if not e['ended_on'] and not bad(e)]
    mains = [m for m in my_members if m['kind'] == 'MAIN' and not m['mistake_action_id']]
    def base_semester(e):
        if e['counted_year_source'] == 'LEFT_OUT':
            had = []
            for m in sorted((m for m in mains if m['id'] != e['membership_id'] and classes[m['class_id']]['study_year'] == e['counted_study_year']),
                            key=lambda m: (years[classes[m['class_id']]['academic_year_id']]['start_date'], when(m['opened_at']))):
                for l in links[m['class_id']]:
                    late = m['result_at'] and when(l['created_at']) > when(m['result_at'])
                    if l['subject_id'] == offerings[e['offering_id']]['subject_id'] and not late: had.append((bool(m['ended_on'] or l['removed_at']), l['semester']))
            # A class that has it now goes first, then one that had it
            if had: return min(had, key=lambda x: x[0])[1]
        return offerings[e['offering_id']]['semester']
    def slot(e):
        o = offerings[e['offering_id']]
        before = [x for x in mine if offerings[x['offering_id']]['subject_id'] == o['subject_id'] and not x['ended_on'] and over(x) and sem(offerings[x['offering_id']]) < sem(o)]
        return (int(e['counted_study_year']), base_semester(min(before, key=lambda x: sem(offerings[x['offering_id']])) if before else e))
    slots = defaultdict(list)
    subjects = defaultdict(list)
    for e in alive: subjects[offerings[e['offering_id']]['subject_id']].append(e)
    failed = []
    for s, l in subjects.items():
        l.sort(key=lambda e: (sem(offerings[e['offering_id']]), when(e['created_at'])))
        finals = [e for e in l if graded[e['id']]['final']]
        best = finals[-1] if finals else None
        if best and not graded[best['id']]['passed']: failed.append(best['id'])
        slots[slot(best or l[-1])].append((s, best))
    taken = {offerings[e['offering_id']]['subject_id'] for e in mine if not e['ended_on']}
    for m in sorted((m for m in mains if not m['ended_on']), key=lambda m: (years[classes[m['class_id']]['academic_year_id']]['start_date'], when(m['opened_at']))):
        for l in links[m['class_id']]:
            if l['removed_at'] or l['subject_id'] in taken or (m['result_at'] and when(l['created_at']) > when(m['result_at'])): continue
            taken.add(l['subject_id']); slots[(int(classes[m['class_id']]['study_year']), l['semester'])].append((l['subject_id'], None))
    out, closed = [], []
    for y in sorted({k[0] for k in slots}):
        semesters, partial, values = [], False, []
        for name in ('FIRST', 'SECOND'):
            rows = slots.get((y, name))
            if not rows: continue
            v = [graded[b['id']]['exact'] for _, b in rows if b]
            partial |= len(v) < len(rows)
            avg = sum(v) / len(v) if v else None
            if v: values.append(avg)
            semesters.append(dict(semester=name, count=len(v), total=len(rows), value=text(avg), counting=sorted(f"{s} {b['id'] if b else '-'}" for s, b in rows)))
        done = [m for m in mains if m['result'] and int(classes[m['class_id']]['study_year']) == y]
        finished = not partial and bool(done) and max(done, key=lambda m: (years[classes[m['class_id']]['academic_year_id']]['start_date'], when(m['opened_at'])))['result'] == 'PASSED'
        value = sum(values) / len(values) if values else None
        if finished: closed.append(value)
        out.append(dict(year=y, finished=finished, value=text(value), only=semesters[0]['semester'] if finished and len(semesters) == 1 else None,
                        text=None if value is None else show(value, F(100), None), semesters=semesters))
    situation = 'NOT_YET'
    open_main = [m for m in mains if not m['ended_on'] and not m['result']]
    if open_main:
        y = classes[open_main[0]['class_id']]['academic_year_id']
        here = [e for e in alive if offerings[e['offering_id']]['academic_year_id'] == y]
        if all(graded[e['id']]['final'] for e in here) and any(e['membership_id'] == open_main[0]['id'] and offerings[e['offering_id']]['semester'] == 'SECOND' for e in here):
            situation = 'WAITS' if failed else 'PASSED'
    singles = {}
    for m in my_members:
        if m['kind'] == 'SUBJECT_ONLY':
            g = [graded[e['id']] for e in alive if e['membership_id'] == m['id']]
            singles[m['id']] = None if not g or not all(x['final'] for x in g) else 'PASSED' if all(x['passed'] for x in g) else 'STAYED'
    for g in graded.values(): del g['exact']
    return dict(enrollments=graded, years=out, overall=text(sum(closed) / len(closed)) if closed else None, situation=situation,
                failed=sorted(failed) if situation == 'WAITS' else [], singles=singles)

site = json.load(open(dump_file))
mine, members = defaultdict(list), defaultdict(list)
for e in enrollments.values(): mine[e['student_id']].append(e)
for m in memberships.values(): members[m['student_id']].append(m)
wrong, seen = [], Counter()
for s, theirs in site.items():
    ours = student(mine[s], members[s])
    if ours != theirs: wrong.append((s, ours, theirs))
    seen['students'] += 1; seen['situation ' + ours['situation']] += 1
    seen['overall grades'] += ours['overall'] is not None
    seen['singles with a result'] += sum(v is not None for v in ours['singles'].values())
    seen['counting repeats'] += len({x for y in ours['years'] for q in y['semesters'] for x in q['counting']} & {f"{offerings[e['offering_id']]['subject_id']} {e['id']}" for e in mine[s] if e['counted_year_source'] == 'REPEAT'})
    for y in ours['years']: seen['years finished' if y['finished'] else 'years partial'] += 1; seen['years with one semester'] += y['only'] is not None
    for e in ours['enrollments'].values():
        seen['subject grades'] += 1; seen['final'] += e['final']; seen['failed'] += e['passed'] is False; seen['waiting results'] += len(e['pending'])
        seen['total not 100'] += e['total'] != '100/1'
        for p in e['parts'].values(): seen[f"part {p[0] if p else 'none'}{' (0, moved)' if p and p[0] == 'MOVED' and p[3] else ''}"] += 1
print(json.dumps(seen, indent=1))
print('different:', len(wrong))
for s, ours, theirs in wrong[:3]:
    for k in ours:
        if ours[k] != theirs[k]:
            if isinstance(ours[k], dict):
                for i in ours[k]:
                    if ours[k][i] != theirs[k].get(i): print(s, k, i, '\n second:', ours[k][i], '\n site:  ', theirs[k].get(i))
            else: print(s, k, '\n second:', ours[k], '\n site:  ', theirs[k])
sys.exit(1 if wrong else 0)
