// Makes the list of results from the files of the runner. node mut-grades-list.mjs <folder of the results> <output file>
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
const [, , dir, out] = process.argv
const read = (name) => existsSync(`${dir}/${name}`)
  ? readFileSync(`${dir}/${name}`, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : []
const verified = new Map(read('mut-grades-verified.jsonl').filter((r) => r.caught).map((r) => [r.id, r]))
const counts = {}
let text = ''
for (const batch of [1, 2, 3]) {
  const results = new Map(read(`mut-grades-r${batch}.jsonl`).map((r) => [r.id, r]))
  text += `\n## Batch ${batch}\n\n`
  for (const [, id, file] of readFileSync(`${dir}/mut-grades-m${batch}.txt`, 'utf8').matchAll(/^@@ (\S+) \| (\S+)/gm)) {
    const [first, later] = [results.get(id), verified.get(id)]
    const state = !first ? 'NOT RUN' : first.odd ? 'ODD, check again' : first.caught ? 'caught'
      : later ? 'not caught, covered now' : 'NOT CAUGHT'
    counts[`${batch} ${state}`] = (counts[`${batch} ${state}`] ?? 0) + 1
    const by = later ?? first
    text += `- ${id} (${file}): ${state}${by?.caught ? `. ${by.file} :: ${by.test}` : ''}\n`
  }
}
writeFileSync(out, text)
console.log(counts)
console.log(text.split('\n').filter((line) => /NOT CAUGHT|ODD/.test(line)).join('\n'))
