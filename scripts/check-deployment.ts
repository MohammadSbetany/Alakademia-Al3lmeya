// Checks a deployment from the server, through its public address: npm run check:deployment -- https://…
import { readBackupEnv } from '@/lib/backup/env'
import { checkDeployment, readSiteAddress } from '@/lib/operations/check-deployment'
import { createStorage } from '@/lib/storage'
import { ACCOUNTS, MORE_STUDENTS } from './dev-seed/people'
import { runScript } from './run-script'

await runScript(async () => {
  const [address = '', ...others] = process.argv.slice(2)
  const site = readSiteAddress(address)
  if (!site || others.length > 0) return 'Usage: npm run check:deployment -- https://the-address-of-the-site (without a path)'

  const lines = await checkDeployment(site, {
    backupStorage: () => createStorage(readBackupEnv(process.env).backups),
    seedIdNumbers: [...Object.values(ACCOUNTS), ...Object.values(MORE_STUDENTS)].map(({ idNumber }) => idNumber),
  })
  for (const { point, isGood, text } of lines) console.log(`${isGood ? 'ok   ' : 'WRONG'} ${point}: ${text}`)
  const count = lines.filter(({ isGood }) => !isGood).length
  if (count > 0) return `${count} of ${lines.length} points are wrong.`
  console.log('Everything is good.')
})
