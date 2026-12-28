import { installAuditProbe } from './audit-probe'
import { giveSiteRights, ROLES, startCluster, type Cluster } from './cluster'
import { migrate } from './migrate'
import { dropDatabase, recreateDatabase, templateDatabase, testDatabase } from './test-db'

/** Only with `npm run test:app-role`: then the site runs with the rights that it has on a real server */
let cluster: Cluster | null = null

// Runs once per test run: migrates the template that every test file is copied from
export async function setup() {
  if (process.env.TEST_APP_ROLE) {
    cluster = await startCluster()
    // The test files get these with the environment of this process
    process.env.TEST_DATABASE_URL = cluster.url('owner', 'alakademia_test')
    process.env.TEST_SITE_DATABASE_URL = cluster.url('app', 'alakademia_test')
  } else {
    delete process.env.TEST_SITE_DATABASE_URL
  }
  const template = templateDatabase()
  try {
    await recreateDatabase(template.url)
    migrate(template.url)
    // Before the rights, like a table that a migration adds
    if (process.env.TEST_AUDIT_PROBE) await installAuditProbe(template.url)
    if (cluster) await giveSiteRights(template.url)
  } catch (error) {
    await cluster?.stop()
    throw error
  }
}

export async function teardown() {
  if (!cluster) {
    await dropDatabase(testDatabase().url)
    await dropDatabase(templateDatabase().url)
    return
  }
  const refused = cluster.log().split('\n').filter((line) => line.startsWith(`${ROLES.app} `) && /permission denied|must be owner/.test(line))
  await cluster.stop()
  // Also when the site caught the error and every test passed
  if (refused.length > 0) throw new Error(`PostgreSQL refused statements of the app role:\n${[...new Set(refused)].join('\n')}`)
}
