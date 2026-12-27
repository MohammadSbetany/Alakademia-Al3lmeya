import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { dump } from './dump'
import { NOW, randomWorld } from './random-world'

it('gives the same as a second program in Python, for random students', async () => {
  const t0 = performance.now(), world = await randomWorld(Number(process.env.SEED ?? 1), Number(process.env.STUDENTS ?? 1500))
  const load = Math.round(performance.now() - t0)
  const all: Record<string, unknown> = {}
  const t = performance.now()
  for (let i = 0; i < world.students.length; i += 100) Object.assign(all, await dump(world.students.slice(i, i + 100), NOW))
  const time = `${JSON.stringify(world.counts)} calculated in ${Math.round(performance.now() - t)} ms\n`
  writeFileSync('./dump'+(process.env.SEED ?? 1)+'.json', JSON.stringify(all))
  const out = spawnSync('python3', ['tests/grades/second_calculation.py', process.env.DATABASE_URL!, './dump'+(process.env.SEED ?? 1)+'.json', NOW.toISOString()], { encoding: 'utf8', maxBuffer: 1e8 })
  writeFileSync('./calculation'+(process.env.SEED ?? 1)+'.txt', `world ${load} ms, ` + time + out.stdout + out.stderr)
  expect(out.status).toBe(0)
  expect(Object.keys(all).length).toBe(world.students.length)
})
