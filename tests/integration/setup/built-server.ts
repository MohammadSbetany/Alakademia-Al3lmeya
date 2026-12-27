import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const root = fileURLToPath(new URL('../../..', import.meta.url))

/** Starts the production build on a free port, with the test database */
export async function startBuiltServer(env: Record<string, string> = {}) {
  if (!existsSync(`${root}/.next/BUILD_ID`)) throw new Error('Run `npm run build` first')
  const server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '--port', '0'], {
    cwd: root,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      TRUSTED_IP_HEADER: 'x-real-ip',
      NEXT_TELEMETRY_DISABLED: '1',
      // STORAGE_LOCAL_DIR is the temporary folder of each-file.ts
      STORAGE_DRIVER: 'local',
      ...env,
    },
  })
  const closed = new Promise<void>((resolve) => server.on('close', () => resolve()))

  let output = ''
  const url = await new Promise<string>((resolve, reject) => {
    const read = (chunk: Buffer) => {
      output += chunk
      const address = output.match(/http:\/\/localhost:\d+/)
      if (address && output.includes('Ready')) resolve(address[0])
    }
    server.stdout.on('data', read)
    server.stderr.on('data', read)
    server.on('close', () => reject(new Error(`The server stopped:\n${output}`)))
  })

  return {
    url,
    pid: server.pid!,
    output: () => output,
    async stop() {
      server.kill()
      await closed
    },
  }
}
