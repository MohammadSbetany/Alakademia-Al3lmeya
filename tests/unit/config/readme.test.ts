import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// The owner follows README.md alone, so everything that it names must exist

const root = join(import.meta.dirname, '../../..')
const read = (file: string) => readFileSync(join(root, file), 'utf8')
const text = read('README.md')
const { scripts, engines } = JSON.parse(read('package.json')) as { scripts: Record<string, string>; engines: { node: string } }

/** A command or an installation makes these, so a new copy of the project does not have them. Git must ignore them */
const MADE_LATER = ['.env', '.next/', 'node_modules/', 'samples/', 'src/generated/']
const isMadeLater = (path: string) => MADE_LATER.some((made) => path === made || (made.endsWith('/') && path.startsWith(made)))

const quoted = [...text.replace(/^```[^]*?^```/gm, '').matchAll(/`([^`\n]+)`/g)].map(([, code]) => code)
const commands = [...text.matchAll(/^```bash\n([^]*?)^```/gm)].map(([, block]) => block).join('') + quoted.join('\n')

describe('README.md', () => {
  it('has only commands of npm that exist, and only programs that are installed', () => {
    const names = [...new Set([...text.matchAll(/npm run ([\w:-]+)/g)].map(([, name]) => name))]
    expect(names.length).toBeGreaterThan(8)
    expect(names.filter((name) => !scripts[name])).toEqual([])
    const programs = [...new Set([...commands.matchAll(/\bnpx ([\w-]+)/g)].map(([, name]) => name))]
    expect(programs.sort()).toEqual(['playwright', 'prisma'])
    expect(programs.filter((name) => !existsSync(join(root, 'node_modules/.bin', name)))).toEqual([])
  })

  it('explains every script of package.json once', () => {
    const table = text.slice(text.indexOf('## All commands'), text.indexOf('## Map of the code'))
    const rows = [...table.matchAll(/^\| `([\w:-]+)` \|/gm)].map(([, name]) => name)
    const alone = ['postinstall', 'predev', 'prebuild']
    for (const name of alone) expect(table).toContain(`\`${name}\``)
    expect([...rows, ...alone].sort()).toEqual(Object.keys(scripts).sort())
  })

  it('has only files and folders that exist', () => {
    // A word with a / inside, or with the ending of a file. An address of the site starts with /
    const isPath = (code: string) => /^[\w.@[\]-]+(\/[\w.@[\]-]*)+$|^[\w-]*\.(env\S*|tsx?|mjs|json|prisma|sh)$/.test(code)
    const inCommands = [...commands.matchAll(/(?<![\w./~-])(?:docs|tests|scripts|src|prisma)\/[\w./[\]-]*/g)].map(([path]) => path)
    const paths = [...new Set([...quoted.filter(isPath), ...inCommands])]
    expect(paths.length).toBeGreaterThan(35)
    expect(paths.filter((path) => !isMadeLater(path) && !existsSync(join(root, path)))).toEqual([])
    const ignored = read('.gitignore').split('\n')
    expect(MADE_LATER.filter((path) => !ignored.includes(path))).toEqual([])
  })

  it('has only links that lead somewhere', () => {
    const links = [...text.matchAll(/\]\((?!https?:)([^)]+)\)/g)].map(([, path]) => path)
    expect(links.length).toBeGreaterThan(10)
    expect(links.filter((path) => !existsSync(join(root, path)))).toEqual([])
  })

  it('has only functions that exist in the file named beside them', () => {
    const pairs = [...text.matchAll(/`(\w+)\(\)` in `([^`]+)`/g)].map(([, name, file]) => ({ name, file }))
    expect(pairs.length).toBeGreaterThan(3)
    expect(pairs.filter(({ name, file }) => !new RegExp(`export (async )?function ${name}\\b`).test(read(file)))).toEqual([])
  })

  it('has only settings that exist', () => {
    const known = new Set([...read('.env.example').matchAll(/^(\w+)=/gm)].map(([, name]) => name))
    const names = [...new Set([...text.matchAll(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g)].map(([name]) => name))]
    expect(names.length).toBeGreaterThan(1)
    expect(names.filter((name) => !known.has(name))).toEqual([])
  })

  it('names the version of Node.js that package.json wants', () => {
    expect(engines.node).toBe('^24.15.0 || >=26.0.0')
    expect(text).toContain('24.15 or newer, or 26 or newer (not 25)')
  })

  it('has the real development accounts', async () => {
    const { ACCOUNTS } = await import('../../../scripts/dev-seed/people')
    const known = Object.values(ACCOUNTS).map(({ phoneNumber, idNumber }) => `${phoneNumber} | ${idNumber}`)
    const named = [...text.matchAll(/\d{10} \| \d{9}/g)].map(([pair]) => pair)
    expect(named).toHaveLength(4)
    expect(named.filter((pair) => !known.includes(pair))).toEqual([])
    // No other phone or ID number is in the file
    expect(text.match(/\d{7,}/g)).toHaveLength(8)
  })
})
