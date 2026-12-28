#!/usr/bin/env python3
"""usage: mut-access-roles.py apply|restore <copy>: every role list lets MUT_ROLE pass too, and writes down where"""
import sys,re,glob,os,shutil
S='/private/tmp/claude-501/s/600476015816/scratchpad'; WT=f'{S}/wt/mut-access'; C=f'{S}/mut-access-w{sys.argv[2]}'
files=[f for f in glob.glob(f'{WT}/src/**/*.ts*',recursive=True)]
central=['src/lib/auth/permissions.ts','src/lib/academics/server-context.ts']
places=[]
for f in files:
    rel=os.path.relpath(f,WT)
    if rel in central: continue
    t=open(f).read()
    if not re.search(r"(requireRole|authorizeChange)\(",t): continue
    n=[0]
    def sub(m):
        n[0]+=1
        # name of the function around it
        before=t[:m.start()]
        fn=re.findall(r"(?:async function|const) (\w+)",before)
        place=f"{rel}#{n[0]}:{fn[-1] if fn else ''}"
        places.append((place,re.findall(r"'(\w+)'",m.group(0))))
        return m.group(0)[:-1]+f", '{place}')"
    new=re.sub(r"requireRole\([^;\n]*?\[[^\]]*\]\)|authorizeChange\(\[[^\]]*\]\)",sub,t)
    if sys.argv[1]=='apply': open(f'{C}/{rel}','w').write(new)
    else: shutil.copy(f,f'{C}/{rel}')
for rel in central:
    t=open(f'{WT}/{rel}').read()
    if sys.argv[1]=='apply':
        w='''
import { appendFileSync } from 'node:fs'
export function widened(role: string, allowed: string[], place = '?'): boolean {
  if (allowed.includes(role)) return true
  if (role !== process.env.MUT_ROLE) return false
  const now = (globalThis as { __vitest_worker__?: { filepath?: string; current?: { name: string } } }).__vitest_worker__
  appendFileSync(process.env.MUT_LOG!, JSON.stringify([place, role, now?.filepath?.split('/tests/')[1] ?? 'BUILT', now?.current?.name ?? null]) + '\\n')
  return true
}
'''
        if 'permissions' in rel:
            t=t.replace("import { redirect } from 'next/navigation'","import { redirect } from 'next/navigation'"+w)
            t=t.replace("requireRole(user: CurrentUser, allowedRoles: Role[]): void","requireRole(user: CurrentUser, allowedRoles: Role[], place?: string): void")
            t=t.replace("if (!allowedRoles.includes(user.role)) redirect","if (!widened(user.role, allowedRoles, place)) redirect")
        else:
            t=t.replace("import { requireAuth } from '@/lib/auth'","import { requireAuth } from '@/lib/auth'\nimport { widened } from '@/lib/auth/permissions'")
            t=t.replace("authorizeChange(allowedRoles: Role[])","authorizeChange(allowedRoles: Role[], place?: string)")
            t=t.replace("if (!allowedRoles.includes(user.role)) return null","if (!widened(user.role, allowedRoles, place)) return null")
        assert t.count('widened(')>=1
        open(f'{C}/{rel}','w').write(t)
    else: shutil.copy(f'{WT}/{rel}',f'{C}/{rel}')
print(len(places))
import json; json.dump(places,open(f'{S}/mut-access-places.json','w'))
