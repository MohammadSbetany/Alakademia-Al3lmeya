// After a restore, after an incident and before a school year: is the data right? It only reads, also while the site runs
import { checkData } from '@/lib/operations/check-data'
import { runScript } from './run-script'

await runScript(async () => {
  if (process.argv.length > 2) return 'Usage: npm run check:data (without anything behind it)'
  let all = 0
  let wrong = 0
  await checkData(({ name, count, ids }) => {
    all += 1
    if (count > 0) wrong += 1
    const rows = `${count} ${count === 1 ? 'row' : 'rows'}: ${ids.join(', ')}${count > ids.length ? ', …' : ''}`
    console.log(count > 0 ? `WRONG ${name} (${rows})` : `ok    ${name}`)
  })
  if (wrong > 0) return `${wrong} of ${all} rules are broken. Change nothing by hand: see part D of docs/incident-plan.md.`
  console.log('Everything is right.')
})
