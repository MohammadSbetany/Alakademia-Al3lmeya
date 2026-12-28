#!/usr/bin/env python3
"""usage: mut-access-prove.py <breaks.py> <id> <vitest args>: a new test of the worktree must fail with the break. Runs in a fourth copy of src"""
import sys,subprocess,shutil,re,os
S='/private/tmp/claude-501/s/600476015816/scratchpad'; WT=f'{S}/wt/mut-access'; C=f'{S}/mut-access-w6'
ns={}; exec(open(f'{S}/{sys.argv[1]}').read(),ns)
b=next(b for b in ns['B'] if b[0]==sys.argv[2])
subprocess.run(['rsync','-a','--delete',f'{WT}/src/',f'{C}/src/'],check=True)
subprocess.run(['rsync','-a','--delete',f'{WT}/tests/',f'{C}/tests/'],check=True)
for p,o,n in b[1]:
    s=open(f'{C}/{p}').read(); assert s.count(o)==1; open(f'{C}/{p}','w').write(s.replace(o,n))
r=subprocess.run([f'{S}/mut-access-t.sh','6']+sys.argv[3:],capture_output=True,text=True)
t=re.sub(r'\x1b\[[0-9;]*m','',r.stdout+r.stderr)
for p,_,_ in b[1]: shutil.copy(f'{WT}/{p}',f'{C}/{p}')
print(b[0],'FAILS as wanted' if r.returncode else 'STILL PASSES')
for l in t.splitlines():
    if re.search(r'FAIL |AssertionError|Tests ',l): print('  ',l.strip()[:230])
