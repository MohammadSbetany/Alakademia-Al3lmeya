import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { execute, giveSiteRights, startCluster, type Cluster } from '../setup/cluster'
import { migrate } from '../setup/migrate'

// The SQL of docs/incident-plan.md, as somebody would paste it: in psql, with the role that only reads (security-operations 7.9)

const PERSON = '0193b1f0-1111-7000-8000-000000000001'
const plan = readFileSync(join(import.meta.dirname, '../../../docs/incident-plan.md'), 'utf8')
const blocks = [...plan.matchAll(/^```sql\n([\s\S]*?)^```$/gm)].map(([, sql]) => sql)

let cluster: Cluster
beforeAll(async () => {
  cluster = await startCluster()
  await execute(cluster.url('owner', 'postgres'), 'CREATE DATABASE site')
  migrate(cluster.url('owner', 'site'))
  await giveSiteRights(cluster.url('owner', 'site'))
  const app = cluster.url('app', 'site')
  await execute(app, `INSERT INTO users (id, full_name, phone_number, id_number_hmac, id_number_last4, role, updated_at)
    VALUES ('${PERSON}', 'The Admin', '0590000001', 'hmac-of-the-admin', '0001', 'ADMIN', now())`)
  await execute(app, `INSERT INTO audit_logs (id, action, details, user_id, created_at)
    VALUES (gen_random_uuid(), 'account_created', '{}', '${PERSON}', '2026-12-27 09:00+02')`)
  await execute(app, `INSERT INTO audit_logs (id, action, details, created_at)
    VALUES (gen_random_uuid(), 'account_phone_updated', '{"accountId": "${PERSON}"}', '2026-12-27 10:00+02')`)
  await execute(app, `INSERT INTO login_attempts (id, phone_number, id_number_hmac, ip_address, successful) VALUES
    (gen_random_uuid(), '0590000001', 'hmac-of-the-admin', '203.0.113.7', true),
    (gen_random_uuid(), '0590000001', 'another', '203.0.113.8', false)`)
})
afterAll(() => cluster?.stop())

it('works in one psql of the backup role, and finds what it promises', async () => {
  expect(blocks).toHaveLength(7) // The two settings, and the questions 1 to 6
  const input = blocks.map((sql, i) => `\\echo == ${i}\n${sql.replace('00000000-0000-0000-0000-000000000000', PERSON)}`).join('\n')
  const running = promisify(execFile)('psql', ['-X', '-v', 'ON_ERROR_STOP=1', cluster.url('backup', 'site')])
  running.child.stdin!.end(input)
  const { stdout, stderr } = await running
  expect(stderr).toBe('')
  const [, admins, byUser, byAction, byTime, logins, failed] = stdout.split(/^== \d\n/m).slice(1)
  expect(admins).toContain('The Admin')
  for (const answer of [byUser, byAction, byTime]) {
    expect(answer).toMatch(/account_phone_updated/)
    expect(answer).toMatch(/2026-12-27 09:00:00\+02 +\| account_created +\| The Admin/)
  }
  expect(logins).toContain('203.0.113.7')
  expect(logins).not.toContain('203.0.113.8')
  expect(failed).toContain('203.0.113.8')
  expect(failed).not.toContain('203.0.113.7')
})
