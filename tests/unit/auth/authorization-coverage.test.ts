import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

// Everything a visitor may use without a login. Keep it short.
// A Server Action is written as 'src/app/actions/auth.ts#loginUser'.
const PUBLIC = [
  'src/app/login/page.tsx',
  // Only the navigation of the person who asks, when there is one
  'src/app/global-not-found.tsx',
  'src/app/admin/not-found.tsx',
  'src/app/actions/auth.ts#loginUser',
  'src/app/actions/auth.ts#logoutUser',
  // One word for the host and a watch service (security-operations 5.1 and 5.2)
  'src/app/api/health/route.ts#GET',
  'src/app/api/health/alarms/route.ts#GET',
]

// Needs a login, but no special role
const ANY_ROLE = [
  'src/app/page.tsx',
  'src/app/403/page.tsx',
  // Answers only with the account ID of the person who asks
  'src/app/api/session/route.ts',
  // Everyone may have books. fileAccess() and allowedEdition() decide about each one
  'src/app/api/books/files/[fileId]/pages/[page]/route.ts',
  'src/app/api/books/editions/[editionId]/position/route.ts',
  'src/app/books/[editionId]/page.tsx',
  'src/app/books/problem/page.tsx',
]

const root = join(import.meta.dirname, '../../..')
const HTTP_METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']

// What Next.js also shows, some of it to visitors: around pages, in place of pages, or at an address of its own
const SPECIAL = new RegExp(`^src/app/(.*/)?(${[
  'layout', 'template', 'loading', 'error', 'global-error', 'not-found', 'global-not-found', 'forbidden', 'unauthorized',
  'sitemap', 'robots', 'manifest', '(icon|apple-icon|opengraph-image|twitter-image)\\d*',
].join('|')})\\.[jt]sx?$`)

type Entry = { id: string; problem: string | null }

/** Finds every page, API route and Server Action in one file, and what is wrong with each */
function check(file: string, source: string): Entry[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1')
  const isPage =
    /^src\/app\/(.*\/)?(page|default)\.[jt]sx?$/.test(file) ||
    (SPECIAL.test(file) && /\b(async|await)\b|@\/lib\/(?!i18n['"])/.test(code)) // Only then it can read data
  const isRoute = /^src\/app\/(.*\/)?route\.[jt]sx?$/.test(file)
  const directives = code.match(/['"`]use server['"`]/g)?.length ?? 0
  const isActions = /^\s*['"]use server['"]/.test(code)

  const entries: Entry[] = []
  if (/^src\/pages\//.test(file)) return [{ id: file, problem: checkPagesRouter(file, code) }]
  // A hidden action inside another function is easy to forget
  if (directives > (isActions ? 1 : 0)) {
    entries.push({ id: `${file}#inline`, problem: "'use server' must be the first line of its file" })
  }
  if (!isPage && !isRoute && !isActions) return entries

  // Otherwise the next lines would not see it
  if (/^(?!export\s).*?(^|[ \t;}])export(?=[\s{*])/m.test(code)) {
    entries.push({ id: `${file}#export`, problem: 'each export must start its own line, with a space after it' })
  }
  // Each exported part, up to its closing bracket at the start of a line
  const parts = code.split(/^export\s+/m).slice(1).map((part) => part.split(/^\}\s*$/m)[0])
  const before = entries.length
  for (const part of parts) {
    if (/^(type|interface)\b/.test(part)) continue
    const name = part.match(/^(?:default\s+)?(?:async\s+)?(?:(?:function|const|let|var)\s+)?(?!(?:const|let|var)\b)(\w+)/)?.[1] ?? part.split('\n')[0]
    // Next.js calls generateMetadata() on its own, so the check of the page does not protect it
    if (isPage && !/^(default|\W)/.test(part) && !/\bgenerate/.test(name)) continue
    if (isRoute && /^\w+$/.test(name) && !HTTP_METHODS.includes(name)) continue
    entries.push({ id: isPage && part.startsWith('default') ? file : `${file}#${name}`, problem: findProblem(file, part, { isActions, isRoute }) })
  }
  if (entries.length === before) entries.push({ id: file, problem: 'no export was found' })
  return entries
}

// The one route of the Pages Router (books-library 10.3). requireAuth() does not work there.
// download.test.ts asks it as a visitor, as every role, with a wrong ID and after a deactivation.
const DOWNLOAD = 'src/pages/api/books/files/[fileId]/download.ts'
const DOWNLOAD_ORDER = [
  'await validateSession(token)', "if (!user) return refuse('session')", 'await fileAccess(user, ',
  'if (!access.ok) return refuse(access.reason)', 'await send(', 'bookStorage().open(',
]
// The Arabic page for what Next.js answers before the proxy. They may use only the texts
const EARLY_ERROR = ['src/pages/_error.tsx', 'src/pages/_document.tsx']
function checkPagesRouter(file: string, code: string): string | null {
  if (EARLY_ERROR.includes(file)) return /@\/lib\/(?!i18n['"])|getServerSideProps/.test(code) ? 'must not read data' : null
  if (file !== DOWNLOAD) return 'pages and API routes belong in src/app'
  const places = DOWNLOAD_ORDER.map((text) => code.indexOf(text))
  return places.every((place, i) => place > (places[i - 1] ?? 0)) ? null : 'must check the session and the file first'
}

// The checks are the first two statements, so nothing is read or changed before them,
// and no condition or try/catch is around them. A parameter has no default value, because that runs even earlier
const PARAMETERS = /\((?:[^()=]|=>|\([^()=]*\))*\)(?:: Promise<[^()]*?>)?/.source
const FIRST = new RegExp(`^(?:default )?async function \\w+${PARAMETERS} \\{\\s*const \\{ user \\} = await requireAuth\\(\\);?(.*)`, 's')

// An action of the academic structure answers a wrong role with a message instead of a redirect (its 20.2).
// The answer must follow at once, because authorizeChange() only returns null then.
const authorizeChangeThen = (stop: string) => new RegExp(
  `^async function \\w+${PARAMETERS} \\{\\s*const (\\w+) = await authorizeChange\\(\\[[^\\]]+\\]\\);?` +
    `\\s*if \\(!\\1\\) return ${stop}`
)
const AUTHORIZE_CHANGE = authorizeChangeThen("fail\\('auth\\.actionForbidden'\\)")
const AUTHORIZE_CHANGE_IN_ROUTE = authorizeChangeThen('forbidden\\(\\)')

// A route that changes data checks the origin first, because Next.js does this only for actions.
// Before it, a route may note when the request arrived. After it come the checks of a page or of an action.
const CHANGES_DATA = /^async function (POST|PUT|PATCH|DELETE)\b/
const BEFORE_LOGIN = new RegExp(
  `^(async function \\w+${PARAMETERS} \\{)(?:\\s*const arrivedAt = new Date\\(\\);?)?` +
    `(\\s*if \\(!hasOwnOrigin\\(request\\.headers\\)\\) return forbidden\\(\\);?(?=\\s))?`
)

// The three routes of an attempt share one beginning, attemptRoute(). tests/integration/exam-taking/routes.test.ts proves
// what it checks. The call is the only statement, and nothing is read while its arguments are made.
const ATTEMPT_ROUTE = new RegExp(
  `^async function (?:POST|PUT)\\(request: Request, \\{ params \\}: AttemptParams\\) \\{` +
    `\\s*return attemptRoute\\(request, params, schema, \\(ctx, [^()]*\\) =>\\s*\\w+\\(ctx, \\{[^(){}]*\\}\\)\\)\\s*$`
)

// The two pages of an exam read the ID first, so the login returns to the exam (exam-taking 17.4).
// Only this form, so nothing about the exam can be read before the check.
const EXAM_PAGE = 'src/app/exams/[id]/page.tsx'
const ATTEMPT_PAGE = 'src/app/exams/[id]/attempt/page.tsx'
const EXAM_FIRST =
  `^default async function \\w+${PARAMETERS} \\{\\s*const examId = readExamId\\(\\(await params\\)\\.id\\);?` +
  `\\s*const \\{ user \\} = await requireAuth\\(examId\\);?\\s*`
const EXAM_FORMS: Record<string, RegExp> = {
  // Every role may open the link. Staff go on to their own page at once, which checks their rights (17.8).
  [EXAM_PAGE]: new RegExp(
    `${EXAM_FIRST}if \\(!examId\\) redirect\\('/403'\\);?` +
      `\\s*if \\(user\\.role !== 'STUDENT'\\) redirect\\([^()\\n]+\\);?[^\\S\\n]*\\n`
  ),
  [ATTEMPT_PAGE]: new RegExp(`${EXAM_FIRST}requireRole\\(user, \\['STUDENT'\\]\\)`),
}

function findProblem(file: string, part: string, { isActions, isRoute }: { isActions: boolean; isRoute: boolean }): string | null {
  if (isActions && AUTHORIZE_CHANGE.test(part)) return null
  if (EXAM_FORMS[file]?.test(part)) return null
  if (isRoute) {
    if (ATTEMPT_ROUTE.test(part)) return null
    const [, , origin] = part.match(BEFORE_LOGIN) ?? []
    if (CHANGES_DATA.test(part) && !origin) return 'must start with `if (!hasOwnOrigin(request.headers)) return forbidden()`'
    part = part.replace(BEFORE_LOGIN, '$1')
    if (AUTHORIZE_CHANGE_IN_ROUTE.test(part)) return null
  }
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
        'src/app/actions/auth.ts#logoutUser',
        'src/app/api/lectures/[id]/attendance/route.ts#POST',
        'src/app/api/practice-exams/[id]/answers/route.ts#POST',
        'src/app/api/classes/[id]/semester-recitations/route.ts#POST',
        'src/app/api/offerings/[id]/activities/route.ts#POST',
        'src/app/api/exams/[id]/attempt/route.ts#POST',
        'src/app/api/attempts/[id]/page/route.ts#POST',
        'src/app/api/attempts/[id]/answers/route.ts#PUT',
        'src/app/api/health/route.ts#GET',
        'src/app/api/health/alarms/route.ts#GET',
      ])
    )
  })

  it('exists, when it is on a list', () => {
    // A route has one entry for each method
    const ids = entries.flatMap(({ id }) => (id.includes('/route.ts#') ? [id, id.split('#')[0]] : [id]))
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

  it('refuses authorizeChange() in pages, which must redirect, and the answer of an action in a route', () => {
    expect(bad(page, `export default async function X() {\n${CHANGE}${STOP}}\n`)).toEqual([page])
    expect(bad(page, `export default async function X() {\n${CHANGE}${STOP_ROUTE}}\n`)).toEqual([page])
    expect(bad(route, action('GET', CHANGE + STOP))).toEqual([`${route}#GET`])
  })

  const ARRIVED = '  const arrivedAt = new Date() // Before anything that can wait\n'
  const ORIGIN = '  if (!hasOwnOrigin(request.headers)) return forbidden()\n'
  const STOP_ROUTE = '  if (!ctx) return forbidden()\n'
  const handler = (method: string, body: string) =>
    `export async function ${method}(request: Request, { params }: { params: Promise<{ id: string }> }) {\n${body}}\n`

  it('accepts a route that checks its origin, and then the login like a page or an action', () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      expect(bad(route, handler(method, ORIGIN + CHANGE + STOP_ROUTE))).toEqual([])
      expect(bad(route, handler(method, ARRIVED + ORIGIN + CHANGE + STOP_ROUTE))).toEqual([])
      expect(bad(route, handler(method, ORIGIN + BOTH))).toEqual([])
    }
    // It only reads, so no origin is needed
    expect(bad(route, handler('GET', CHANGE + STOP_ROUTE))).toEqual([])
    expect(bad(route, handler('GET', ARRIVED + BOTH))).toEqual([])
  })

  it.each([
    ['without the origin check', ARRIVED + CHANGE + STOP_ROUTE],
    ['without the origin check, with the checks of a page', BOTH],
    ['with the origin check in a comment', `  // ${ORIGIN}${CHANGE}${STOP_ROUTE}`],
    ['that goes on after a foreign origin', `  if (!hasOwnOrigin(request.headers)) console.log('no')\n${CHANGE}${STOP_ROUTE}`],
    ['that calls the origin check without using it', `  hasOwnOrigin(request.headers)\n${CHANGE}${STOP_ROUTE}`],
    ['that turns the origin check around', `  if (hasOwnOrigin(request.headers)) return forbidden()\n${CHANGE}${STOP_ROUTE}`],
    ['that checks the origin of something else', `  if (!hasOwnOrigin(other.headers)) return forbidden()\n${CHANGE}${STOP_ROUTE}`],
    ['that checks the origin after the login', CHANGE + STOP_ROUTE + ORIGIN],
    ['without a login', ARRIVED + ORIGIN],
    ['without the answer for a wrong role', ORIGIN + CHANGE],
    ['with the answer of an action', ORIGIN + CHANGE + STOP],
    ['that looks at another variable', `${ORIGIN}${CHANGE}  if (!raw) return forbidden()\n`],
    ['that answers too late', `${ORIGIN}${CHANGE}  await save(ctx)\n${STOP_ROUTE}`],
    ['that reads the input before the origin check', `  const input = await request.arrayBuffer()\n${ORIGIN}${CHANGE}${STOP_ROUTE}`],
    ['that reads the input first', `${ORIGIN}  const input = await request.json()\n${CHANGE}${STOP_ROUTE}`],
    ['that does more than note the time', `  const arrivedAt = new Date(await now())\n${ORIGIN}${CHANGE}${STOP_ROUTE}`],
    ['without a role', `${ORIGIN}  const ctx = await authorizeChange([])\n${STOP_ROUTE}`],
    ['without waiting for the check', `${ORIGIN}  const ctx = authorizeChange(['ADMIN'])\n${STOP_ROUTE}`],
    ['with a check only for the login', ORIGIN + AUTH],
  ])('refuses a route %s', (_case, body) => {
    expect(bad(route, handler('POST', body))).toEqual([`${route}#POST`])
  })

  it('accepts only the download in the Pages Router, and only with its checks in order', () => {
    const lines = DOWNLOAD_ORDER.map((text) => `  ${text}`)
    const source = (parts: string[]) => `export default async function handler() {\n${parts.join('\n')}\n}\n`
    expect(bad(DOWNLOAD, source(lines))).toEqual([])
    expect(bad('src/pages/api/books/files/[fileId]/other.ts', source(lines))).toHaveLength(1)
    for (let i = 0; i < 4; i++) {
      expect(bad(DOWNLOAD, source(lines.toSpliced(i, 1)))).toEqual([DOWNLOAD])
      expect(bad(DOWNLOAD, source([...lines.toSpliced(i, 1), lines[i]]))).toEqual([DOWNLOAD])
      expect(bad(DOWNLOAD, source(lines.with(i, `  //${lines[i]}`)))).toEqual([DOWNLOAD])
    }
  })

  it('accepts the error page of the Pages Router only without data', () => {
    expect(bad('src/pages/_error.tsx', `import { messages } from '@/lib/i18n'\n`)).toEqual([])
    expect(bad('src/pages/_error.tsx', `import { db } from '@/lib/db'\n`)).toEqual(['src/pages/_error.tsx'])
    expect(bad('src/pages/index.tsx', '')).toEqual(['src/pages/index.tsx'])
  })

  const attempt = (body: string, head = 'async function POST(request: Request, { params }: AttemptParams)') =>
    `export ${head} {\n${body}}\n`
  const CALL = '  return attemptRoute(request, params, schema, (ctx, { id, arrivedAt }, input) =>\n    save(ctx, { id, arrivedAt, ...input }))\n'

  it('accepts a route that is only a call of attemptRoute()', () => {
    expect(bad(route, `const schema = z.strictObject({})\n${attempt(CALL)}`)).toEqual([])
  })

  it.each([
    ['something before it', `  await save(params)\n${CALL}`],
    ['the call without return', CALL.replace('return ', '')],
    ['the call in a comment', `  // ${CALL}`],
    ['the call in a condition', `  if (request.headers.get('x'))\n${CALL}`],
    ['a schema that is made from the request', CALL.replace('schema', 'await read(request)')],
    ['data that is read for the arguments', CALL.replace('...input }', 'exam: await find(id) }')],
    ['another request', CALL.replace('(request,', '(new Request(url),')],
    ['work that does not get the person', CALL.replace('save(ctx,', 'save(null,')],
    ['another helper', CALL.replace('attemptRoute', 'myRoute')],
    ['something after it', `${CALL}  || await save()\n`],
  ])('refuses attemptRoute() with %s', (_case, body) => {
    expect(bad(route, attempt(body))).toEqual([`${route}#POST`])
  })

  it('refuses attemptRoute() in another method, in an action, and with a default value that reads data', () => {
    expect(bad(route, attempt(CALL, 'async function GET(request: Request, { params }: AttemptParams)'))).toEqual([`${route}#GET`])
    expect(bad(route, attempt(CALL, 'async function POST(request: Request, { params }: AttemptParams, x = read())'))).toEqual([`${route}#POST`])
    expect(bad(actions, `'use server'\n${attempt(CALL)}`)).toEqual([`${actions}#POST`])
  })

  it('refuses the origin check as the only check of an action or a page', () => {
    expect(bad(actions, `'use server'\n${action('a', ORIGIN + CHANGE + STOP)}`)).toEqual([`${actions}#a`])
    expect(bad(page, `export default async function X() {\n${ORIGIN}${BOTH}}\n`)).toEqual([page])
  })

  const READ = '  const examId = readExamId((await params).id)\n'
  const EXAM_AUTH = '  const { user } = await requireAuth(examId)\n'
  const NO_ID = "  if (!examId) redirect('/403')\n"
  const STAFF = "  if (user.role !== 'STUDENT') redirect(`/${user.role === 'ADMIN' ? 'admin' : 'teacher'}/exams/${examId}`)\n"
  const STUDENT = "  requireRole(user, ['STUDENT'])\n"
  const DATA = '  const exam = await ownExam(db, user.id, examId)\n'
  const examPage = (body: string) =>
    `export default async function X({ params }: { params: Promise<{ id: string }> }) {\n${body}}\n`

  it('accepts the two exam pages, which read the ID first', () => {
    expect(bad(EXAM_PAGE, examPage(READ + EXAM_AUTH + NO_ID + STAFF + DATA))).toEqual([])
    expect(bad(ATTEMPT_PAGE, examPage(READ + EXAM_AUTH + STUDENT + DATA))).toEqual([])
  })

  it.each([
    ['the form of the exam page in another page', page, READ + EXAM_AUTH + NO_ID + STAFF],
    ['the form of the attempt page in another page', page, READ + EXAM_AUTH + STUDENT],
    ['an ID that is not checked', ATTEMPT_PAGE, `  const examId = (await params).id\n${EXAM_AUTH}${STUDENT}`],
    ['an unchecked value for the login', ATTEMPT_PAGE, `${READ}  const { user } = await requireAuth((await params).id)\n${STUDENT}`],
    ['data of the exam before the login', EXAM_PAGE, `${READ}  const exam = await findExam(examId)\n${EXAM_AUTH}${NO_ID}${STAFF}`],
    ['data of the exam before staff leave', EXAM_PAGE, READ + EXAM_AUTH + NO_ID + DATA + STAFF],
    ['an exam page without the check of the ID', EXAM_PAGE, READ + EXAM_AUTH + STAFF],
    ['an exam page on which staff stay', EXAM_PAGE, READ + EXAM_AUTH + NO_ID + DATA],
    ['an exam page on which only one role leaves', EXAM_PAGE, `${READ}${EXAM_AUTH}${NO_ID}  if (user.role === 'ADMIN') redirect('/admin')\n`],
    ['staff who leave only sometimes', EXAM_PAGE, READ + EXAM_AUTH + NO_ID + STAFF.replace("'STUDENT')", "'STUDENT' && x)")],
    ['an attempt page without a role', ATTEMPT_PAGE, READ + EXAM_AUTH + DATA],
    ['an attempt page for every role', ATTEMPT_PAGE, `${READ}${EXAM_AUTH}  requireRole(user, ['STUDENT', 'TEACHER'])\n`],
    ['an attempt page with the check in a comment', ATTEMPT_PAGE, `${READ}${EXAM_AUTH}  // ${STUDENT}${DATA}`],
  ])('refuses %s', (_case, file, body) => {
    expect(bad(file, examPage(body))).toEqual([file])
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
    ['a value of a parameter that reads data', page, `export default async function X({ a = db.user.findMany() }) {\n${BOTH}}\n`, page],
    ['a value of a parameter that changes data', actions, `'use server'\n${action('a', BOTH).replace('()', '(x = db.user.deleteMany())')}`, `${actions}#a`],
    ['route methods taken out of an object', route, `${action('GET', BOTH)}export const { POST } = handlers\n`, `${route}#const { POST } = handlers`],
    ['an export without a space', actions, `'use server'\n${action('a', BOTH)}export{ b }\n`, `${actions}#export`],
    ['an export that is not at the start of a line', actions, `'use server'\n${action('a', BOTH)}  export async function b() {}\n`, `${actions}#export`],
    ['a "not found" page that reads data', 'src/app/not-found.tsx', `export default async function X() {\n  await db.user.count()\n}\n`, 'src/app/not-found.tsx'],
    ['a loading page that reads data', 'src/app/x/loading.tsx', `export default async function X() {\n  await db.user.count()\n}\n`, 'src/app/x/loading.tsx'],
    ['a picture made from data', 'src/app/exams/[id]/opengraph-image.tsx', `export default async function X() {\n  await db.exam.count()\n}\n`, 'src/app/exams/[id]/opengraph-image.tsx'],
    ['a site map made from data, without async', 'src/app/sitemap.ts', `import { db } from '@/lib/db'\nexport default function X() {\n  return db.exam.findMany()\n}\n`, 'src/app/sitemap.ts'],
    ['a site map made from data', 'src/app/sitemap.ts', `export default async function X() {\n  return db.exam.findMany()\n}\n`, 'src/app/sitemap.ts'],
  ])('refuses %s', (_case, file, source, id) => {
    expect(bad(file, source)).toEqual([id])
  })
})
