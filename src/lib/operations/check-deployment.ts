import { randomInt, randomUUID } from 'node:crypto'
import { dayBefore, hebronDay, startOfDay } from '@/lib/academics/calendar'
import { env, type StorageEnv } from '@/lib/config/env'
import { db } from '@/lib/db'
import {
  countUsersByHmac, findAttemptAddress, findLastBackup, readDatabaseState, readDayStarts, readSecretCheck, readServerState,
} from '@/lib/db/queries/operations'
import { ANSWERS_MEMORY, checkAnswersPdf } from '@/lib/ready-results'
import { computeIdNumberHmac } from '@/lib/security'
import { bookStorage, checkAddOnlyStorage, checkStorage, createStorage } from '@/lib/storage'
import { isInFuture } from './alarms'
import { errorCode } from './deploy-database'
import { secretCheckValue } from './secret-check'
import { findDatabaseProblems, findMigrationProblem, MIGRATION_PROBLEMS, PROBLEMS } from './start-checks'

// Only for scripts/check-deployment.ts, so index.ts does not export it. It changes nothing except one failed login with
// its audit entry, and its test files. No line has a secret, a phone number, an ID number or the address of a database

export type Line = { point: string; isGood: boolean; text: string }
type Finding = Omit<Line, 'point'>
const good = (text = 'good'): Finding => ({ isGood: true, text })
const wrong = (text: string): Finding => ({ isGood: false, text })
const goodUnless = (problems: string[]): Finding => (problems.length === 0 ? good() : wrong(problems.join('; ')))

type Options = {
  backupEnv: () => Readonly<StorageEnv>
  /** The accounts of the development seed, which everybody can read in the code */
  seedIdNumbers: string[]
  now?: Date
}

const HOUR = 60 * 60 * 1000
const MAX_BACKUP_AGE = 3 * HOUR
const ANSWER_MS = 20_000
// Of the network that is reserved for examples, so nobody has it
const FALSE_ADDRESS = '192.0.2.66'
const FALSE_HOST = 'other-site.example'

/** `https://host` or `https://host:port`, and nothing else. Null: another text */
export function readSiteAddress(text: string): URL | null {
  const url = URL.parse(text)
  return url && url.protocol === 'https:' && url.href === `${url.origin}/` ? url : null
}

/** One line for each point of security-operations 8.1. A check that cannot run is a wrong line, and the others go on */
export async function checkDeployment(site: URL, { backupEnv, seedIdNumbers, now = new Date() }: Options): Promise<Line[]> {
  const loginPages = once(() => readLoginPages(site))
  const checks: [string, () => Promise<Finding>][] = [
    ['Database role', checkRole],
    ['Migrations', checkMigrations],
    ['HMAC_SECRET', checkSecret],
    ['Connection to the database', checkConnection],
    ['Log of the database', checkVerbosity],
    ['Clock changes', async () => clockFinding(await readDayStarts(db, hebronDay(now), 366))],
    ['Storage of the books', async () => storageFinding(await checkStorage(bookStorage))],
    ['Storage of the backups', () => checkBackupStorage(backupEnv)],
    ['PDF of the answers', checkPdf],
    ['Last backup', () => checkLastBackup(now)],
    ['Development accounts', () => checkSeedAccounts(seedIdNumbers)],
    ['http', () => checkRedirect(site)],
    ['Headers', async () => checkHeaders(await loginPages())],
    ['Cache', async () => checkCache(await loginPages())],
    ['Origin', () => checkOrigin(site)],
    ['Address of the visitor', () => checkVisitorAddress(site)],
  ]
  const lines: Line[] = []
  for (const [point, check] of checks) {
    const finding = await check().catch((error) => wrong(`could not be checked: ${errorCode(error)}`))
    lines.push({ point, ...finding })
  }
  return lines
}

// ---- The server ----

async function checkRole(): Promise<Finding> {
  return goodUnless(findDatabaseProblems(await readDatabaseState(db)).map((problem) => PROBLEMS[problem]))
}

/**
 * The command runs in the folder of the site, so the migrations beside it are those of the version that is installed.
 * Without this line, a new version that was started without `npm run db:deploy` got "Everything is good"
 */
async function checkMigrations(): Promise<Finding> {
  const problem = await findMigrationProblem()
  return problem === null ? good() : wrong(MIGRATION_PROBLEMS[problem])
}

async function checkSecret(): Promise<Finding> {
  const saved = await readSecretCheck(db)
  if (saved === null) return wrong('the database has no check value yet. Start the site once')
  return saved === secretCheckValue() ? good() : wrong('HMAC_SECRET or HMAC_SECRET_EXTRA is not the one of this database. Nobody can log in')
}

async function checkConnection(): Promise<Finding> {
  const url = new URL(env.DATABASE_URL)
  // Like the driver: `?host=` wins over the host before it, and the last one of two settings wins. A path is a socket of this computer
  const host = url.searchParams.getAll('host').at(-1) || url.hostname
  if (['localhost', '127.0.0.1', '[::1]', '::1'].includes(host) || host.startsWith('/')) return good('good. The database is on this computer')
  const problems = []
  if (!(await readServerState(db)).encrypted) problems.push('the connection to PostgreSQL is not encrypted')
  if (url.searchParams.getAll('sslmode').at(-1) !== 'verify-full') {
    problems.push('the certificate may not be checked. Add sslmode=verify-full to DATABASE_URL')
  }
  if (problems.length > 0) return goodUnless(problems)
  return good('good. With a connection pooler, this shows only the way from the pooler to PostgreSQL')
}

async function checkVerbosity(): Promise<Finding> {
  const { verbosity, explainFrom } = await readServerState(db)
  const problems = []
  if (verbosity !== 'terse') problems.push('set log_error_verbosity = terse in PostgreSQL. Its log can get values of ID numbers now')
  // terse hides the values of a logged statement, but not the plan that auto_explain writes: a plan repeats the values, also without its parameters
  if (explainFrom !== null && explainFrom !== '-1') {
    problems.push('set auto_explain.log_min_duration = -1 in PostgreSQL, or do not load auto_explain. Its log gets phone numbers and other values now')
  }
  return goodUnless(problems)
}

const NOT_RIGHT = 'When the authorities say another day, update Node.js and the time zone data of the PostgreSQL server'

/**
 * The days on which the clock in Hebron changes are decided from year to year. Node.js and PostgreSQL each have their own
 * list. An old one would start an exam one hour early or late, and nothing else would show it
 */
export function clockFinding(days: { day: string; start: Date }[]): Finding {
  const other = days.find(({ day, start }) => start.getTime() !== startOfDay(day).getTime())
  if (other) return wrong(`Node.js and PostgreSQL do not agree about the clock in Hebron on ${dayBefore(other.day)}. ${NOT_RIGHT}`)
  const changes = days.filter(({ start }, i) => i + 1 < days.length && days[i + 1].start.getTime() - start.getTime() !== 24 * HOUR)
  return good(`good. In the next 12 months the clock in Hebron changes on ${changes.map(({ day }) => day).join(' and ') || 'no day'}. ${NOT_RIGHT}`)
}

const storageFinding = (problem: string | null): Finding => (problem === null ? good() : wrong(`failed while ${problem}`))

async function checkBackupStorage(backupEnv: Options['backupEnv']): Promise<Finding> {
  let isFolder = false
  const { problem, canDelete } = await checkAddOnlyStorage(() => {
    const settings = backupEnv()
    isFolder = settings.STORAGE_DRIVER === 'local'
    return createStorage(settings)
  })
  if (problem) return storageFinding(problem)
  // A folder has no keys
  if (isFolder) return good('good. It is a folder, so who gets into this computer can delete the backups')
  if (canDelete) return wrong('the key can delete files, so who gets into this server can delete all backups. Give it only the right to add')
  return good('good. This does not show whether the key can replace a file: the storage must keep old versions or lock them')
}

async function checkPdf(): Promise<Finding> {
  try {
    await checkAnswersPdf()
  } catch {
    return wrong('it cannot be made. The host must allow native programs, and the packages and the folder src/lib/ready-results must be on the server')
  }
  // Another system counts free memory in its own way, and the real server is Linux
  return memoryFinding(process.platform === 'linux' ? process.availableMemory() : null)
}

/** `free` in bytes. Null: it is not known */
export function memoryFinding(free: number | null): Finding {
  if (free === null) return good('good. The free memory is checked only on Linux')
  return free >= ANSWERS_MEMORY
    ? good()
    : wrong(`only ${Math.floor(free / 1e8) / 10} GB of memory are free. A file with many long questions needs up to 2 GB, and without it the system can stop the site or PostgreSQL`)
}

async function checkLastBackup(now: Date): Promise<Finding> {
  const last = await findLastBackup(db)
  if (!last) return wrong('there is none. Run npm run backup')
  if (isInFuture(last, now)) return wrong('its time is in the future. Set the clock of the computer that runs npm run backup, and run it again')
  const age = now.getTime() - last.getTime()
  return age <= MAX_BACKUP_AGE ? good() : wrong(`it is ${Math.floor(age / HOUR)} hours old. Look at the scheduled command for npm run backup`)
}

async function checkSeedAccounts(idNumbers: string[]): Promise<Finding> {
  const count = await countUsersByHmac(db, idNumbers.map(computeIdNumberHmac))
  return count === 0 ? good() : wrong(`${count} accounts of the development seed exist. Everybody can log in with them. Use a new, empty database`)
}

// ---- The public address ----

type Answer = { status: number; headers: Headers; body: string }

async function ask(url: URL, init: RequestInit = {}): Promise<Answer> {
  try {
    const response = await fetch(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(ANSWER_MS) })
    return { status: response.status, headers: response.headers, body: await response.text() }
  } catch (error) {
    // fetch() hides why: for example a certificate that is not valid
    throw (error as Error).cause ?? error
  }
}

function once<T>(work: () => Promise<T>): () => Promise<T> {
  let result: Promise<T> | undefined
  return () => (result ??= work())
}

const readLoginPages = async (site: URL): Promise<Answer[]> => {
  const url = new URL('/login', site)
  return [await ask(url), await ask(url)]
}

async function checkRedirect(site: URL): Promise<Finding> {
  const url = new URL('/login', site)
  url.protocol = 'http:'
  const { status, headers } = await ask(url)
  const target = URL.parse(headers.get('location') ?? '')
  return [301, 307, 308].includes(status) && target?.protocol === 'https:' && target.host === site.host
    ? good()
    : wrong(`the proxy must answer http only with a redirect (308) to https and the same host. The status was ${status}`)
}

const nonceOf = ({ headers }: Answer) => /'nonce-([\w+/=]+)'/.exec(headers.get('content-security-policy') ?? '')?.[1]

function checkHeaders(pages: Answer[]): Finding {
  const status = pages.find((page) => page.status !== 200)?.status
  if (status) return wrong(`the login page answered with status ${status}`)

  const rules: [name: string, isRight: (value: string, page: Answer) => boolean][] = [
    ['Content-Security-Policy', (value, page) =>
      ["default-src 'self'", "object-src 'none'", "frame-ancestors 'none'"].every((part) => value.includes(part))
      && !value.includes("'unsafe-") && page.body.includes(`nonce="${nonceOf(page)}"`)],
    ['Strict-Transport-Security', (value) => Number(/^max-age=(\d+)/.exec(value)?.[1]) >= 31_536_000 && !/includeSubDomains/i.test(value)],
    ['X-Content-Type-Options', (value) => value === 'nosniff'],
    ['Referrer-Policy', (value) => value === 'same-origin'],
    ['Permissions-Policy', (value) => ['camera=()', 'microphone=()', 'geolocation=()'].every((part) => value.includes(part))],
    ['Cache-Control', (value) => value.includes('private') && value.includes('no-store')],
  ]
  const names = rules.filter(([name, isRight]) => pages.some((page) => !isRight(page.headers.get(name) ?? '', page))).map(([name]) => name)
  return names.length === 0 ? good() : wrong(`the proxy must pass on the headers of the site as they are. Missing or changed: ${names.join(', ')}`)
}

function checkCache(pages: Answer[]): Finding {
  const [first, second] = pages.map(nonceOf)
  // Without a nonce, checkHeaders() says what is wrong
  const isKept = pages.some(({ headers }) => headers.has('age')) || (first !== undefined && first === second)
  return isKept ? wrong('a page came from a cache, or two pages have the same nonce. The proxy must keep no answers of the site') : good()
}

/** Without a session, so nothing can start. The site answers 403 to another origin, and else sends to the login */
async function checkOrigin(site: URL): Promise<Finding> {
  const post = async (headers: Record<string, string>) => {
    const { status } = await ask(new URL(`/api/exams/${randomUUID()}/attempt`, site), {
      method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: '{"intro":[]}',
    })
    return status
  }
  const own = await post({ origin: site.origin })
  if (own === 403) return wrong('the site refuses its own pages. The proxy must pass on the public host name (Host or X-Forwarded-Host)')
  if (own < 300 || own > 399) return wrong(`a request without a login got the status ${own}`)
  if ((await post({ origin: `https://${FALSE_HOST}` })) !== 403) return wrong('the site accepts requests from another site')
  return (await post({ origin: `https://${FALSE_HOST}`, 'x-forwarded-host': FALSE_HOST })) === 403
    ? good()
    : wrong('a visitor chooses the host name. The proxy must replace X-Forwarded-Host in every request')
}

/** Sends one wrong login with a false address in every usual header, and looks which address the site has saved (4.2) */
async function checkVisitorAddress(site: URL): Promise<Finding> {
  const header = env.TRUSTED_IP_HEADER
  if (!header) return wrong('TRUSTED_IP_HEADER is not set, so no limit for one address works')

  // Of nobody: no phone number starts with 05000 and no ID number with 000. Other ones each time, so no lock grows
  const phoneNumber = `05000${String(randomInt(100_000)).padStart(5, '0')}`
  const idNumber = String(randomInt(1_000, 1_000_000)).padStart(9, '0')
  const url = new URL('/login', site)
  const form = readForm((await ask(url)).body)
  form.set('phoneNumber', phoneNumber)
  form.set('idNumber', idNumber)
  const { status } = await ask(url, {
    method: 'POST',
    body: form,
    headers: {
      origin: site.origin, 'x-forwarded-for': FALSE_ADDRESS, 'x-real-ip': FALSE_ADDRESS, forwarded: `for=${FALSE_ADDRESS}`,
      [header.toLowerCase()]: FALSE_ADDRESS,
    },
  })

  const saved = await findAttemptAddress(db, phoneNumber)
  if (saved === undefined) return wrong(`the login did not arrive in this database (status ${status}). Is this the address of this site?`)
  if (saved === null) return wrong(`the site got no valid address, so it has no limit for one. The proxy must set ${header} to one address, and not add to it or remove it`)
  if (saved === FALSE_ADDRESS) return wrong(`a visitor chooses the address. The proxy must replace ${header} in every request`)
  const start = saved.includes(':') ? saved.split(':').slice(0, 2).join(':') : saved.split('.').slice(0, 2).join('.')
  const note = isPrivate(saved) ? '. This is a private address. Run the command from another place too: when it is there the same, all visitors share it' : ''
  return good(`good. Your address starts with ${start}${note}`)
}

const isPrivate = (ip: string) => /^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|f[cd]|fe80|0:0:0:0:)/i.test(ip)

/** The hidden fields of the login form. With them Next.js finds the Server Action also without JavaScript */
function readForm(html: string): FormData {
  const form = new FormData()
  const plain = (value = '') =>
    value.replaceAll('&quot;', '"').replaceAll('&#x27;', "'").replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&')
  for (const [input] of html.matchAll(/<input[^>]*type="hidden"[^>]*>/g)) {
    const name = /name="([^"]*)"/.exec(input)?.[1]
    if (name) form.set(plain(name), plain(/value="([^"]*)"/.exec(input)?.[1]))
  }
  return form
}
