import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Requirement 1 of foundation-auth: the files that every other part needs

const root = join(import.meta.dirname, '../../..')
const read = (file: string) => readFileSync(join(root, file), 'utf8')

describe('the files of the project', () => {
  it('ask for Node.js 24 and exactly the chosen versions (1.1, 1.4)', () => {
    const { engines, dependencies, devDependencies } = JSON.parse(read('package.json'))
    expect(engines.node).toBe('^24.15.0 || >=26.0.0')
    const { packages } = JSON.parse(read('package-lock.json'))
    expect(packages[''].engines.node).toBe(engines.node)
    // The tests need jsdom, and it does not run with every version 24
    expect(packages['node_modules/jsdom'].engines.node.split(' || ')).toEqual(expect.arrayContaining(engines.node.split(' || ')))
    expect(read('docs/deployment.md')).toContain('Node.js 24.15 or newer')
    expect({ ...dependencies, ...devDependencies }).toMatchObject({
      next: '16.5.3', typescript: '7.1.2', prisma: '7.10.1', '@prisma/client': '7.10.1', '@prisma/adapter-pg': '7.10.1',
      tailwindcss: '4.3.5', zod: '4.6.7', vitest: '5.1.2', '@playwright/test': '1.66.1',
    })
  })

  it('use strict TypeScript and the alias @/ (1.1, 1.6)', () => {
    const { compilerOptions } = JSON.parse(read('tsconfig.json'))
    expect(compilerOptions).toMatchObject({ strict: true, paths: { '@/*': ['./src/*'] } })
    // Nothing that belongs to "strict" is switched off again
    expect(Object.entries(compilerOptions).filter(([name, value]) => /^(strict|noImplicit)/.test(name) && value === false)).toEqual([])
  })

  it('are in the planned folders (1.3)', () => {
    const folders = ['src/app', 'src/lib', 'src/components', 'prisma', 'tests/unit', 'tests/integration', 'tests/e2e']
    expect(folders.filter((folder) => !existsSync(join(root, folder)))).toEqual([])
  })

  it('load no page in advance: links come from ui/Link, and a search form says so itself', () => {
    const files = readdirSync(join(root, 'src'), { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.tsx'))
    const using = (name: string) => files.filter((file) => read(`src/${file}`).includes(`from '${name}'`)).map((file) => file.replaceAll('\\', '/'))
    expect(using('next/link')).toEqual(['components/ui/Link.tsx'])
    for (const file of using('next/form')) expect([file, read(`src/${file}`).match(/<Form\s+prefetch=\{false\}/g)?.length]).toEqual([file, 1])
  })

  it('have an example of the settings, without a secret (1.5)', () => {
    const settings = new Map(read('.env.example').split('\n').filter((line) => /^\w+=/.test(line))
      .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]))
    for (const name of ['DATABASE_URL', 'HMAC_SECRET', 'TRUSTED_IP_HEADER', 'NODE_ENV', 'ADMIN_NAME', 'ADMIN_PHONE', 'ADMIN_ID_NUMBER']) {
      expect([name, settings.has(name)]).toEqual([name, true])
    }
    // The one database address is that of the own computer
    expect([...settings].filter(([, value]) => value).map(([name]) => name)).toEqual(['DATABASE_URL', 'NODE_ENV'])
    expect(new URL(settings.get('DATABASE_URL')!).hostname).toBe('localhost')
  })

  it('keep secrets, packages and build output out of Git (1.8)', () => {
    const ignored = (path: string) => {
      try {
        execFileSync('git', ['check-ignore', '--no-index', '-q', path], { cwd: root })
        return true
      } catch (error) {
        if ((error as { status?: number }).status === 1) return false
        throw error
      }
    }
    const secret = ['.env', '.env.local', '.env.production', 'node_modules/x', '.next/x', 'build/x', 'dist/x', 'x.tsbuildinfo']
    expect(secret.filter((path) => !ignored(path))).toEqual([])
    expect(['.env.example', 'package.json', 'src/proxy.ts'].filter(ignored)).toEqual([])
  })
})
