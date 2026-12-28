import json,re,sys
S='/private/tmp/claude-501/s/600476015816/scratchpad/'
r=sys.argv[1]
pl=json.load(open(S+'mut-access-places.json'))
hits=[json.loads(l) for l in open(S+f'mut-access-hits-{r}.txt')]
t=re.sub(r'\x1b\[[0-9;]*m','',open(S+f'mut-access-roles-{r}.log').read())
failed={l.split('>')[-1].strip():1 for l in t.splitlines() if re.match(r'\s*FAIL\s',l)}
print(re.findall(r'Tests .*|Test Files .*',t)); 
need=[p for p,a in pl if r not in a]
by={}
for p,_,f,n in hits: by.setdefault(p,set()).add((f,n))
print('places without the role:',len(need),'tried by a test:',len([p for p in need if p in by]))
print('NOT TRIED:'); [print('  ',p) for p in need if p not in by]
print('TRIED IN DIRECT TESTS, and no test with that name failed:')
for p in need:
    if p in by:
        d={n for f,n in by[p] if f!='BUILT'}; b=any(f=='BUILT' for f,n in by[p])
        if not any(n in failed for n in d if n) :
            print('  ',p,'BUILT' if b else '',[ (n or '')[:60] for n in d][:3])
