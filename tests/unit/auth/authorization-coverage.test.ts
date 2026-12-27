import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

// Everything a visitor may use without a login. Keep it short.
// A Server Action is written as 'src/app/actions/auth.ts#loginUser'.
const PUBLIC = [
  'src/app/login/page.tsx',
  'src/app/activate/page.tsx',
  'src/app/actions/auth.ts#loginUser',
  'src/app/actions/auth.ts#activateAccount',
  'src/app/actions/auth.ts#logoutUser',
]

// Needs a login, but no special role
const ANY_ROLE = ['src/app/page.tsx', 'src/app/403/page.tsx']

const root = join(import.meta.dirname, '../../..')
const HTTP_METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']

type Entry = { id: string; problem: string | null }

/** Finds every page, API route and Server Action in one file, and what is wrong with each */
function check(file: string, source: string): Entry[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1')
  const isPage = /^src\/app\/(.*\/)?page\.[jt]sx?$/.test(file)
  const isRoute = /^src\/app\/(.*\/)?route\.[jt]sx?$/.test(file)
  const directives = code.match(/['"`]use server['"`]/g)?.length ?? 0
  const isActions = /^\s*['"]use server['"]/.test(code)

  const entries: Entry[] = []
  // A hidden action inside another function is easy to forget
  if (directives > (isActions ? 1 : 0)) {
    entries.push({ id: `${file}#inline`, problem: "'use server' must be the first line of its file" })
  }
  if (!isPage && !isRoute && !isActions) return entries

  // Each exported part, up to its closing bracket at the start of a line
  const parts = code.split(/^export\s+/m).slice(1).map((part) => part.split(/^\}\s*$/m)[0])
  const before = entries.length
  for (const part of parts) {
    if (/^(type|interface)\b/.test(part)) continue
    const name = part.match(/^(?:default\s+)?(?:async\s+)?(?:function|const|let|var)?\s*(\w+)/)?.[1] ?? part.split('\n')[0]
    if (isPage && !part.startsWith('default')) continue
    if (isRoute && /^\w+$/.test(name) && !HTTP_METHODS.includes(name)) continue
    entries.push({ id: isPage ? file : `${file}#${name}`, problem: findProblem(file, part, isActions) })
  }
  if (entries.length === before) entries.push({ id: file, problem: 'no export was found' })
  return entries
}

// The first statement of the action, and right after it the answer for a wrong role. It returns null then,
// because an action answers with a message instead of a redirect (academic-structure 20.2).
const AUTHORIZE_CHANGE =
  /^\S.*\{\n {2}const (\w+) = await authorizeChange\(\[[^\]]+\]\)\n {2}if \(!\1\) return fail\('auth\.actionForbidden'\)$/m

function findProblem(file: string, part: string, isAction: boolean): string | null {
  const start = part.match(AUTHORIZE_CHANGE)
  // No other body was opened before it, so nothing runs before the check
  if (isAction && start && !part.slice(0, start.index).includes('{\n')) return null
  // First, so nothing is read or changed before the check
  if (part.match(/\bawait\s+(\w+)/)?.[1] !== 'requireAuth') return 'must start with `await requireAuth()`'
  if (!ANY_ROLE.includes(file) && !/\brequireRole\(user, \[/.test(part)) return 'must call `requireRole(user, [...])`'
  return null
}

const files = readdirSync(join(root, 'src'), { recursive: true, encoding: 'utf8' })
  .map((file) => relative(root, join(root, 'src', file)))
  .filter((file) => /\.[cm]?[jt]sx?$/.test(file) && !file.startsWith('src/generated/'))
const entries = files.flatMap((file) => check(file, readFileSync(join(root, file), 'utf8')))

describe('every page, API route and Server Action', () => {
  it('checks the login and the role, or is on the public list', () => {
    const problems = entries.filter(({ id, problem }) => problem && !PUBLIC.includes(id))
    expect(problems).toEqual([])
  })

  it('is found by the scan', () => {
    expect(entries.map(({ id }) => id)).toEqual(
      expect.arrayContaining([
        'src/app/page.tsx',
        'src/app/admin/dashboard/page.tsx',
        'src/app/teacher/dashboard/page.tsx',
        'src/app/student/dashboard/page.tsx',
        'src/app/actions/auth.ts#loginUser',
        'src/app/actions/auth.ts#activateAccount',
        'src/app/actions/auth.ts#logoutUser',
      ])
    )
  })

  it('exists, when it is on a list', () => {
    const ids = entries.map(({ id }) => id)
    expect([...PUBLIC, ...ANY_ROLE].filter((id) => !ids.includes(id))).toEqual([])
  })
})

describe('the scan', () => {
  const page = 'src/app/x/page.tsx'
  const route = 'src/app/api/x/route.ts'
  const actions = 'src/app/actions/x.ts'
  const AUTH = '  const { user } = await requireAuth()\n'
  const BOTH = `${AUTH}  requireRole(user, ['ADMIN'])\n`
  const action = (name: string, body: string) => `export async function ${name}() {\n${body}}\n`
  const bad = (file: string, source: string) =>
    check(file, source).filter(({ problem }) => problem).map(({ id }) => id)

  it('accepts code with both checks', () => {
    expect(bad(page, `export default async function X({\n  params,\n}: Props) {\n${BOTH}}\n`)).toEqual([])
    expect(bad(route, `export const dynamic = 'auto'\n${action('GET', BOTH)}`)).toEqual([])
    expect(bad(actions, `'use server'\nexport type A = 1\n${action('a', BOTH)}${action('b', BOTH)}`)).toEqual([])
    expect(check('src/lib/x.ts', action('a', ''))).toEqual([])
  })

  const CHANGE = `  const ctx = await authorizeChange(['ADMIN'])\n`
  const STOP = `  if (!ctx) return fail('auth.actionForbidden')\n`

  it('accepts an action that starts with authorizeChange() and stops for a wrong role', () => {
    const long = `export async function b(\n  raw: unknown\n): Promise<Outcome<null>> {\n${CHANGE}${STOP}  return save(ctx, raw)\n}\n`
    expect(bad(actions, `'use server'\n${action('a', CHANGE + STOP)}${long}`)).toEqual([])
  })

  it.each([
    ['without the answer for a wrong role', CHANGE],
    ['with a check in a comment', `  // const ctx = await authorizeChange(['ADMIN'])\n${STOP}`],
    ['with the answer in a comment', `${CHANGE}  // if (!ctx) return fail('auth.actionForbidden')\n`],
    ['that goes on when the result is null', `${CHANGE}  if (!ctx) console.log('no')\n`],
    ['that looks at another variable', `${CHANGE}  if (!raw) return fail('auth.actionForbidden')\n`],
    ['that answers too late', `${CHANGE}  await save(ctx)\n${STOP}`],
    ['that changes data first', `  await save()\n${CHANGE}${STOP}`],
    ['that starts a change first', `  save()\n${CHANGE}${STOP}`],
    ['with the check inside a condition', `  if (raw) {\n  ${CHANGE}  ${STOP}  }\n`],
    ['without a role', `  const ctx = await authorizeChange([])\n${STOP}`],
    ['that does not wait for the check', `  const ctx = authorizeChange(['ADMIN'])\n${STOP}`],
  ])('refuses an action %s', (_case, body) => {
    expect(bad(actions, `'use server'\n${action('a', body)}`)).toEqual([`${actions}#a`])
  })

  it('refuses authorizeChange() in pages and routes, which must redirect', () => {
    expect(bad(page, `export default async function X() {\n${CHANGE}${STOP}}\n`)).toEqual([page])
    expect(bad(route, action('GET', CHANGE + STOP))).toEqual([`${route}#GET`])
  })

  it.each([
    ['a page without a check', page, 'export default function X() {\n}\n', page],
    ['a page without a role', page, `export default async function X() {\n${AUTH}}\n`, page],
    ['a check that is not awaited', page, `export default async function X() {\n  requireAuth()\n}\n`, page],
    ['a check in a comment', page, `export default async function X() {\n  // ${BOTH}}\n`, page],
    ['a check in another function', page, `export default async function X() {\n}\n${action('y', BOTH)}`, page],
    ['data that is read before the check', page, `export default async function X() {\n  await db.user.count()\n${BOTH}}\n`, page],
    ['a page exported by name', page, `async function X() {\n${BOTH}}\nexport default X\n`, page],
    ['one of two actions', actions, `'use server'\n${action('a', BOTH)}${action('b', '')}`, `${actions}#b`],
    ['an action written as a constant', actions, `'use server'\nexport const c = async () => {\n}\n`, `${actions}#c`],
    ['an action file in another folder', 'src/lib/x.ts', `'use server'\n${action('a', '')}`, 'src/lib/x.ts#a'],
    ['one of two route methods', route, `${action('GET', BOTH)}${action('POST', '')}`, `${route}#POST`],
    ['a route exported from another file', route, `export { GET } from './other'\n`, `${route}#{ GET } from './other'`],
    ['an action inside a component', 'src/components/x.tsx', `<form action={async () => { 'use server' }} />`, 'src/components/x.tsx#inline'],
  ])('refuses %s', (_case, file, source, id) => {
    expect(bad(file, source)).toEqual([id])
  })
})
