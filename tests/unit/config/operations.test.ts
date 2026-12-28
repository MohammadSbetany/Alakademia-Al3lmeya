import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { reachedFrom, readSource, sourceFiles } from '../source-files'

// security-operations: what the code of the site must not have, and whether the two guides fit the code

const root = join(import.meta.dirname, '../../..')
const read = (file: string) => readFileSync(join(root, file), 'utf8')

describe('the site', () => {
  /** Everything that Next.js runs: pages, actions, routes, the proxy and the start */
  const entries = sourceFiles.filter((file) => /^(app|pages)\//.test(file) || /^(proxy|instrumentation[\w-]*)\.ts$/.test(file))

  it('has no way to the commands of the operator: they run only in a terminal (7.7)', () => {
    const commands = sourceFiles.filter((file) =>
      file.startsWith('lib/backup/') || /^lib\/operations\/(add-secret|end-sessions|deploy-database|check-deployment|check-exams)\.ts$/.test(file))
    expect(commands.length).toBeGreaterThan(10)
    const reached = new Set(entries.flatMap((file) => reachedFrom(file, { values: true })))
    expect(reached).toContain('lib/operations/alarms.ts')
    expect(commands.filter((file) => reached.has(file))).toEqual([])
  })

  it('sends nothing to another server, except to the storage, so no alarm is a message (5.9)', () => {
    const callers = sourceFiles.filter((file) => file.startsWith('lib/') && /\bfetch\(|from 'node:(https?|net|tls|dgram|http2)'|WebSocket/.test(readSource(file)))
    // `db` ends a lost connection to the database, `ip.ts` only reads the text of an address, and check-deployment.ts is no part
    // of the site (see above)
    expect(callers.sort()).toEqual(['lib/db/index.ts', 'lib/operations/check-deployment.ts', 'lib/security/ip.ts', 'lib/storage/s3.ts'])
  })

  it('has no plain form with an action: a refused one would lose what was typed (1.7)', () => {
    const plain = sourceFiles.filter((file) => /<form\b[^>]*\saction=\{|\bformAction=\{/.test(readSource(file)))
    // The login may show the error page
    expect(plain.sort()).toEqual(['components/auth/LoginForm.tsx', 'components/ui/ActionForm.tsx'])
  })
})

/** The address of a heading, as GitHub makes it */
const anchor = (heading: string) => heading.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replaceAll(' ', '-')

describe.each(['docs/deployment.md', 'docs/incident-plan.md'])('%s', (file) => {
  const text = read(file)

  it('has only commands and scripts that exist', () => {
    const { scripts } = JSON.parse(read('package.json'))
    const commands = [...new Set([...text.matchAll(/npm run ([\w:-]+)/g)].map(([, name]) => name))]
    expect(commands.length).toBeGreaterThan(4)
    expect(commands.filter((name) => !scripts[name])).toEqual([])
    expect([...text.matchAll(/scripts\/[\w-]+\.\w+/g)].filter(([path]) => !existsSync(join(root, path)))).toEqual([])
  })

  it('has only settings that exist', () => {
    const known = new Set([...read('.env.example').matchAll(/^(\w+)=/gm)].map(([, name]) => name))
    const names = [...new Set([...text.matchAll(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g)].map(([name]) => name))]
    expect(names.length).toBeGreaterThan(4)
    expect(names.filter((name) => !known.has(name))).toEqual([])
  })

  it('has only links that lead somewhere', () => {
    for (const [, path, target] of text.matchAll(/\]\((?!https?:)([^)#]*)(?:#([^)]+))?\)/g)) {
      const linked = path ? `docs/${path}` : file
      expect(existsSync(join(root, linked)), linked).toBe(true)
      if (target) expect([...read(linked).matchAll(/^#+ (.+)$/gm)].map(([, heading]) => anchor(heading))).toContain(target)
    }
  })
})

describe('files with secrets or personal data', () => {
  const ignored = (name: string) => spawnSync('git', ['check-ignore', '-q', name], { cwd: root }).status === 0

  // What the guides create, and what a person may leave in the folder: one `git add` would take it to GitHub
  it.each([
    '.env', '.env.local', '.env.production', 'backup.env', 'backup-key.txt', 'docs/backup-key.txt', 'backup-key-2027.txt',
    'BACKUP.dump.age', 'backup.dump', 'restore/2026-12-28.dump.age', 'restore/2026-12-28.json.age', 'ca.pem', 'server.key',
    '.storage/books/x/original.pdf', 'samples/questions.docx',
  ])('Git does not take %s', (name) => {
    expect(ignored(name)).toBe(true)
  })

  it('Git still takes the example of the settings and the keys of the tests', () => {
    for (const name of ['.env.example', 'src/lib/books/keys.ts', 'tests/unit/books/keys.test.ts']) expect(ignored(name), name).toBe(false)
  })

  it('the guide never writes the private key of the backups into the folder of the project', () => {
    const lines = read('docs/deployment.md').split('\n').filter((line) => /generateIdentity|age-keygen/.test(line) && /backup-key\.txt/.test(line))
    expect(lines.length).toBeGreaterThan(1)
    // Either the line itself names the folder of the keys, or it runs there
    const folder = read('docs/deployment.md').match(/mkdir -p (~\/alakademia-keys) && cd \1\n[^\n]*age-keygen -pq -o backup-key\.txt/)
    expect(folder).not.toBeNull()
    for (const line of lines.filter((line) => line.includes('generateIdentity'))) expect(line).toContain('> ~/alakademia-keys/backup-key.txt')
  })
})
