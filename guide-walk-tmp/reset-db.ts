import { recreateDatabase, dropDatabase } from '../tests/integration/setup/test-db'
const url = process.env.DATABASE_URL!
if (process.argv[2] === 'drop') await dropDatabase(url)
else await recreateDatabase(url, undefined, { force: true })
console.log('ok', process.argv[2] ?? 'recreate')
