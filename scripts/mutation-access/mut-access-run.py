#!/usr/bin/env python3
"""usage: mut-access-run.py <copy> <breaks.py> [id ...]   Applies one break at a time in a copy, runs tests, restores."""
import sys, os, re, subprocess, shutil, time, json
S='/private/tmp/claude-501/s/600476015816/scratchpad'; WT=f'{S}/wt/mut-access'
n=sys.argv[1]; C=f'{S}/mut-access-w{n}'
done=[]
ns={}; exec(open(sys.argv[2]).read(), ns); B=ns['B']
only=[a for a in sys.argv[3:] if a!='--check']
out=open(f'{S}/mut-access-results.txt','a')
def run(files, bail=True):
    args=[f'{S}/mut-access-t.sh', n]+(['--bail','1'] if bail else [])+files+[a for e in ['**/built-*','**/unit/config/**','**/pdfjs-files.test.ts','**/unit/books/make-test-books*','**/speed.test.ts','**/backfill.test.ts','**/random-*.test.ts','**/constraints.test.ts','**/exams/parallel.test.ts','**/exam-taking/parallel.test.ts','**/tests/integration/practice/route.test.ts']+done for a in ('--exclude',e)]
    p=subprocess.Popen(args,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
    try: p.stdout_text,_=p.communicate(timeout=240)
    except subprocess.TimeoutExpired:
        p.terminate(); p.stdout_text,_=p.communicate(); return 0,[],'CUT OFF AFTER 240 s\n'+(p.stdout_text or '')
    t=re.sub(r'\x1b\[[0-9;]*m','',p.stdout_text)
    fails=[l.strip() for l in t.splitlines() if re.match(r'\s*FAIL\s',l)]
    return p.returncode,fails,t
def edit(path,old,new):
    s=open(f'{C}/{path}').read()
    k=s.count(old)
    if k!=1: raise SystemExit(f'{path}: {k} matches for {old!r}')
    open(f'{C}/{path}','w').write(s.replace(old,new))
# validate first
for b in B:
    if only and b[0] not in only: continue
    for (p,o,_) in b[1]:
        k=open(f'{WT}/{p}').read().count(o)
        if k!=1: print('BAD',b[0],p,k,repr(o)); 
if '--check' in sys.argv: sys.exit()
for b in B:
    id,edits,stages=b[0],b[1],b[2]
    if only and id not in only: continue
    if not only and any(l.startswith(id+" ") for l in open(f"{S}/mut-access-results.txt")): continue
    t0=time.time(); res='NOT CAUGHT'
    try:
        for (p,o,nw) in edits: edit(p,o,nw)
        for k,st in enumerate(stages[:2]):
            done=['**/'+f.replace('tests/','tests/',1)+'*' for prev in stages[:k] for f in prev if f.startswith('tests/integration')]
            code,fails,txt=run(st)
            if 'No test files found' in txt: continue
            if code!=0:
                open(f'{S}/mut-access-log-{id}.txt','w').write(txt)
                res='caught: '+(' || '.join(dict.fromkeys(fails))[:400] if fails else 'NO FAIL LINE '+txt[-300:].replace('\n',' '))
                break
        else:
            open(f'{S}/mut-access-log-{id}.txt','w').write(txt)
            if 'CUT OFF' in txt: res+=' (second stage cut off)'
    except SystemExit as e: res='BAD '+str(e)
    finally:
        for (p,_,_) in edits: shutil.copy(f'{WT}/{p}',f'{C}/{p}')
    line=f'{id} [{time.time()-t0:.0f}s] {res}'
    print(line,flush=True); out.write(line+'\n'); out.flush()
