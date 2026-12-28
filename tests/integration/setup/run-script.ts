import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { checkOutput } from './one-query-at-a-time'
import { siteDatabaseUrl } from './test-db'

const root = fileURLToPath(new URL('../../..', import.meta.url))
const ENV_FILE = '--env-file-if-exists=.env'

export type ScriptResult = { status: number; stdout: string; stderr: string }

type Options = {
  args?: string[]
  env?: Record<string, string | undefined>
  cwd?: string
  /** What the script reads from stdin. Null leaves stdin open, without data. */
  input?: string | null
}

/**
 * Runs a script of package.json as its own process, but without .env. It gets only the variables
 * listed here, and the database is always the checked test database.
 */
export function runScript(name: string, { args = [], env = {}, cwd = root, input = '' }: Options = {}) {
  const command: string = JSON.parse(readFileSync(`${root}/package.json`, 'utf8')).scripts[name]
  const [program, ...parts] = command.split(' ')
  if (program !== 'node' || !parts.includes(ENV_FILE)) throw new Error(`Unexpected script: ${name}`)
  // Full paths, so another cwd runs the same files
  const nodeArgs = parts
    .filter((part) => part !== ENV_FILE)
    .map((part) => {
      if (part.startsWith('./')) return pathToFileURL(`${root}/${part}`).href
      return part.endsWith('.ts') ? `${root}/${part}` : part
    })

  return new Promise<ScriptResult>((resolve, reject) => {
    const childEnv: Record<string, string | undefined> = {
      PATH: process.env.PATH,
      DATABASE_URL: siteDatabaseUrl(),
      HMAC_SECRET: process.env.HMAC_SECRET,
      ...env,
    }
    const child = execFile(process.execPath, [...nodeArgs, ...args], { cwd, env: childEnv as NodeJS.ProcessEnv }, (error, stdout, stderr) => {
      try {
        checkOutput(stderr)
      } catch (fault) {
        return reject(fault)
      }
      resolve({ status: error ? Number(error.code) : 0, stdout, stderr })
    })
    if (input !== null) child.stdin!.end(input)
  })
}
