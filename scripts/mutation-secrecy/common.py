# Helpers for the batches
EXCLUDE = ['**/built-*', '**/speed.test.ts', '**/random-*.test.ts', '**/backfill.test.ts', '**/many-years.test.ts', '**/parallel.test.ts']
def t(*files):
    """One stage: these test files (unit/... or integration/...), in the projects that they need"""
    projects = sorted({f.split('/')[0] for f in files})
    return [a for p in projects for a in ('--project', p)] + ['tests/' + f for f in files] + [a for e in EXCLUDE for a in ('--exclude', e)]
q = 'src/lib/db/queries/'
