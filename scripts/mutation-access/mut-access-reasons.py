import re,sys
S='/private/tmp/claude-501/s/600476015816/scratchpad/'
only=set(sys.argv[1:])
for l in open(S+'mut-access-results.txt'):
    if 'caught: ' not in l or 'NOT CAUGHT' in l: continue
    id=l.split()[0]
    if only and id not in only: continue
    t=open(S+f'mut-access-log-{id}.txt').read()
    e=re.findall(r'^\s*((?:\w*Error|Unhandled)\b.*)$',t,re.M)
    s='TIME?' if re.search(r'timed out in|Test timed|Hook timed',t) else ''
    print(id,s,(e[0] if e else 'NO ERROR LINE')[:150],'|',l.split('FAIL')[-1].split('>')[-1].strip()[:70])
