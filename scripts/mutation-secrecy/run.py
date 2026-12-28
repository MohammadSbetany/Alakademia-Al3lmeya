#!/usr/bin/env python3
"""usage: run.py <batch.py> [id ...] [--check]
Applies one break at a time in a plain copy of the worktree (PLAY, outside Git), runs the tests of its stages there,
writes the result, and copies the original files back. The worktree of the branch never holds a break."""
import sys, os, re, subprocess, time
S = '/private/tmp/claude-501/s/600476015816/scratchpad'
WT = f'{S}/wt/mut-secrecy'
PLAY = f'{S}/mut-secrecy-play'
HERE = f'{WT}/scripts/mutation-secrecy'
RESULTS = f'{HERE}/results.txt'
os.chdir(WT)
ns = {}
exec(open(sys.argv[1]).read(), ns)
B = ns['B']
only = [a for a in sys.argv[2:] if not a.startswith('--')]
BY_TIME = re.compile(r'timed out|auth\.busy|P1001|P2028|P2024|ECONNREFUSED|Timeout')

def sh(*args):
    return subprocess.run(args, capture_output=True, text=True)

def load_ok():
    for _ in range(3):
        if os.getloadavg()[0] < 25: return
        time.sleep(25)

def run(args):
    load_ok()
    p = subprocess.Popen([f'{S}/mut-secrecy-p.sh', '--bail', '1'] + args, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    try:
        out, _ = p.communicate(timeout=420)
    except subprocess.TimeoutExpired:
        p.terminate(); out, _ = p.communicate(); return 0, [], 'CUT OFF AFTER 420 s\n' + (out or '')
    t = re.sub(r'\x1b\[[0-9;]*m', '', out)
    fails = [l.strip() for l in t.splitlines() if re.match(r'\s*FAIL\s', l)] or [l.strip() for l in t.splitlines() if re.match(r'\s*×\s', l)]
    return p.returncode, fails, t

def clean():
    """The worktree has no change in src, and the copy has the same src"""
    return sh('git', 'status', '--porcelain', '--', 'src', 'prisma').stdout.strip() == '' and sh('diff', '-rq', f'{WT}/src', f'{PLAY}/src').stdout.strip() == ''

bad = False
for b in B:
    if only and b[0] not in only: continue
    for (p, o, _) in b[3]:
        k = open(p).read().count(o)
        if k != 1: print('BAD', b[0], p, k, repr(o)[:120]); bad = True
if '--check' in sys.argv or bad: sys.exit(1 if bad else 0)
sh('rsync', '-a', '--delete', f'{WT}/src/', f'{PLAY}/src/'); sh('rsync', '-a', '--delete', f'{WT}/tests/', f'{PLAY}/tests/')
if not clean(): sys.exit('src is not clean')
done = set(l.split(' | ')[0] for l in open(RESULTS)) if os.path.exists(RESULTS) else set()
for (id, group, what, edits, stages) in B:
    if only and id not in only: continue
    if not only and id in done: continue
    t0 = time.time(); res = 'NOT CAUGHT'; where = ''
    try:
        for (p, o, n) in edits:
            s = open(f'{PLAY}/{p}').read()
            where = where or f'{p}:{s[:s.index(o)].count(chr(10)) + 1}'
            open(f'{PLAY}/{p}', 'w').write(s.replace(o, n))
        txt = ''
        for st in stages:
            code, fails, txt = run(st)
            if 'No test files found' in txt: res = 'NO TEST FILES ' + ' '.join(st); break
            if code != 0:
                first = fails[0][:230] if fails else 'NO FAIL LINE ' + txt[-300:].replace('\n', ' ')
                by_time = ' (BY TIME?)' if BY_TIME.search(txt) else ''
                res = f'caught{by_time}: {first}'
                break
        if 'CUT OFF' in txt: res += ' (cut off)'
        open(f'{S}/mut-secrecy-logs/{id}.txt', 'w').write(txt)
    finally:
        for (p, _, _) in edits: sh('cp', f'{WT}/{p}', f'{PLAY}/{p}')
        if not clean(): sys.exit('could not undo ' + id)
    line = f'{id} | {group} | {where} | {what} | {res} | {time.time() - t0:.0f}s'
    print(line, flush=True)
    if not only or id not in done: open(RESULTS, 'a').write(line + '\n')
    else: open(RESULTS, 'a').write('AGAIN ' + line + '\n')
