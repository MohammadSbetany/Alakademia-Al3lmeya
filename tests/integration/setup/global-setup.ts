import { migrate } from './migrate'
import { dropDatabase, recreateDatabase, templateDatabase, testDatabase } from './test-db'

// Runs once per test run: migrates the template that every test file is copied from
export async function setup() {
  const template = templateDatabase()
  await recreateDatabase(template.url)
  migrate(template.url)
}

export async function teardown() {
  await dropDatabase(testDatabase().url)
  await dropDatabase(templateDatabase().url)
}
