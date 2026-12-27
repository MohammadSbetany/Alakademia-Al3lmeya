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
  // An async layout can read data too, and it is shown around pages of every role
  const isPage =
    /^src\/app\/(.*\/)?(page|default)\.[jt]sx?$/.test(file) ||
    (/^src\/app\/(.*\/)?(layout|template)\.[jt]sx?$/.test(file) && /\b(async|await)\b/.test(code))
  const isRoute = /^src\/app\/(.*\/)?route\.[jt]sx?$/.test(file)
  const directives = code.match(/['"`]use server['"`]/g)?.length ?? 0
  const isActions = /^\s*['"]use server['"]/.test(code)

  const entries: Entry[] = []
  if (/^src\/pages\//.test(file)) return [{ id: file, problem: 'pages and API routes belong in src/app' }]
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
    // Next.js calls generateMetadata() on its own, so the check of the page does not protect it
    if (isPage && !/^(default|\W)/.test(part) && !name.startsWith('generate')) continue
    if (isRoute && /^\w+$/.test(name) && !HTTP_METHODS.includes(name)) continue
    entries.push({ id: isPage && part.startsWith('default') ? file : `${file}#${name}`, problem: findProblem(file, part) })
  }
  if (entries.length === before) entries.push({ id: file, problem: 'no export was found' })
  return entries
}

// The checks are the first two statements, so nothing is read or changed before them,
// and no condition or try/catch is around them
const PARAMETERS = /\((?:[^()]|\([^()]*\))*\)(?:: Promise<[^()]*?>)?/.source
const FIRST = new RegExp(`^(?:default )?async function \\w+${PARAMETERS} \\{\\s*const \\{ user \\} = await requireAuth\\(\\);?(.*)`, 's')

function findProblem(file: string, part: string): string | null {
  const rest = part.match(FIRST)?.[1]
  if (rest === undefined) return 'must be an async function that starts with `const { user } = await requireAuth()`'
  if (!ANY_ROLE.includes(file) && !/^\s*requireRole\(user, \[/.test(rest)) return 'must call `requireRole(user, [...])` next'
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
    const metadata = `export async function generateMetadata({ params }: Props): Promise<Metadata> {\n${BOTH}}\n`
    expect(bad(page, `${metadata}export default async function X() {\n${BOTH}}\n`)).toEqual([])
    expect(bad(actions, `'use server'\nexport async function a(\n  _: E | null,\n  form: FormData\n): Promise<Result<{ id: string }>> {\n${BOTH}}\n`)).toEqual([])
    expect(check('src/app/x/layout.tsx', 'export default function X({ children }) {\n}\n')).toEqual([])
    expect(check('src/lib/x.ts', action('a', ''))).toEqual([])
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
    ['a check that catches its own redirect', page, `export default async function X() {\n  try {\n${BOTH}  } catch {}\n}\n`, page],
    ['a check that runs only sometimes', page, `export default async function X({ a }) {\n  if (a) {\n${BOTH}  }\n}\n`, page],
    ['data that is read before the check, without await', page, `export default async function X() {\n  const rows = db.user.findMany()\n${BOTH}}\n`, page],
    ['a change between the two checks', actions, `'use server'\n${action('a', `${AUTH}  await db.user.deleteMany()\n  requireRole(user, ['ADMIN'])\n`)}`, `${actions}#a`],
    ['a role check that runs only sometimes', actions, `'use server'\n${action('a', `${AUTH}  if (x) requireRole(user, ['ADMIN'])\n`)}`, `${actions}#a`],
    ['a page title that is made from data', page, `${action('generateMetadata', '')}export default async function X() {\n${BOTH}}\n`, `${page}#generateMetadata`],
    ['a layout that reads data', 'src/app/x/layout.tsx', `export default async function X() {\n  await db.user.count()\n}\n`, 'src/app/x/layout.tsx'],
    ['the default part of a parallel route', 'src/app/x/@a/default.tsx', `export default function X() {\n}\n`, 'src/app/x/@a/default.tsx'],
    ['a page or API outside src/app', 'src/pages/api/x.ts', `export default function X() {\n}\n`, 'src/pages/api/x.ts'],
    ['an action inside a component', 'src/components/x.tsx', `<form action={async () => { 'use server' }} />`, 'src/components/x.tsx#inline'],
  ])('refuses %s', (_case, file, source, id) => {
    expect(bad(file, source)).toEqual([id])
  })
})
