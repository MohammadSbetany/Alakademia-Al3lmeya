import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { refusedMeasureDatabase } from '../../../scripts/measure-exam-data'

const root = fileURLToPath(new URL('../../..', import.meta.url))
const address = (rest: string) => `postgresql://owner:secret-word@localhost:5432/${rest}`

it.each([
  'alakademia_test_speed', 'alakademia_test_speed?sslmode=verify-full&sslrootcert=/etc/ca.pem',
])('the speed of an exam is measured on %s', (rest) => {
  expect(refusedMeasureDatabase(address(rest))).toBeNull()
})

it.each([
  'alakademia', 'alakademia_dev', 'alakademia_test', 'alakademia_test_', 'my_alakademia_test_speed', 'alakademia_test_speed/x',
  'alakademia_test_Speed', 'alakademia_test_speed%20', '', 'alakademia?x=alakademia_test_speed',
  // These would lead to another database than the one in the path
  'alakademia_test_speed?host=db.example.org', 'alakademia_test_speed?dbname=alakademia', 'alakademia_test_speed?options=-c%20x=y',
  'alakademia_test_speed#alakademia',
])('and never on %s', (rest) => {
  expect(refusedMeasureDatabase(address(rest))).toMatch(/^Refused/)
})

it.each([undefined, '', 'alakademia_test_speed', 'mysql://localhost/alakademia_test_speed'])('nor without an address: %s', (value) => {
  expect(refusedMeasureDatabase(value)).toMatch(/^MEASURE_DATABASE_URL is/)
})

it.each(['exam', 'grades'])('measure:%s itself refuses another database before it connects, and does not show the password', async (name) => {
  const [status, output] = await new Promise<[unknown, string]>((resolve) => {
    execFile(
      process.execPath, ['--import', './scripts/register-ts.mjs', `scripts/measure-${name}.ts`],
      // The real address of the site must not be used either
      { cwd: root, env: { PATH: process.env.PATH, MEASURE_DATABASE_URL: address('alakademia'), DATABASE_URL: address('alakademia_test_x') } as unknown as NodeJS.ProcessEnv },
      (error, stdout, stderr) => resolve([error?.code, stdout + stderr])
    )
  })
  expect([status, output]).toEqual([1, `${refusedMeasureDatabase(address('alakademia'))}\n`])
  expect(output).not.toContain('secret-word')
}, 20_000)
