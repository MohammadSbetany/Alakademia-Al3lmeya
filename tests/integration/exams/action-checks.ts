import { clearCookies, redirectOf } from '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { refresh } from 'next/cache'
import { beforeEach, expect, it, vi } from 'vitest'
import type { SaveOutcome } from '@/lib/question-bank'
import { unchanged } from '../academics/world'
import { logIn, logInAs } from '../setup/log-in'
import { comeFrom, newPerson } from '../setup/people'
import { result, school, type School } from './world'

type Action = (raw: unknown) => Promise<SaveOutcome<unknown>>
type Valid = Record<string, unknown>

/**
 * `valid` prepares an own school and gives an input that can be saved. `wrong` are inputs that the forms never send.
 * `target` is the ID that a teacher could guess. `teacher`: the teacher of the offering may run it too
 */
export function itIsAnExamAction(
  action: Action,
  valid: (s: School) => Valid | Promise<Valid>,
  { wrong = [], target, teacher }: { wrong?: Valid[]; target: string; teacher: boolean }
) {
  beforeEach(() => {
    clearCookies()
    comeFrom(newPerson().ipAddress)
    vi.mocked(refresh).mockClear()
  })
  const forbidden = async (input: unknown) => {
    expect(result(await unchanged(() => action(input)))).toBe('auth.actionForbidden')
    expect(refresh).not.toHaveBeenCalled()
  }

  it('refuses students, also those of the offering', async () => {
    const s = await school()
    const input = await valid(s)
    await logIn(s.students[0])
    await forbidden(input)
    await forbidden({})
  })

  it('refuses a teacher of another offering, with the same answer as for an unknown ID', async () => {
    const [s, other] = [await school(), await school()]
    const input = await valid(s)
    await logIn(other.teacher)
    await forbidden(input)
    await forbidden({ ...input, [target]: randomUUID() })
    if (!teacher) {
      await logIn(s.teacher)
      await forbidden(input)
      await forbidden({})
    }
  })

  it('sends a visitor to the login page', async () => {
    const input = await valid(await school())
    expect(await unchanged(() => redirectOf(() => action(input)))).toBe('/login')
  })

  it('refuses input that no form of the site sends, and an unknown ID, and then saves the right one', async () => {
    const s = await school()
    const input = await valid(s)
    await logInAs('ADMIN')
    const extras = [{ actor: 'automatic' }, { role: 'ADMIN' }, { [target]: 'x' }, { [target]: randomUUID() }, ...wrong]
    const inputs = [...extras.map((extra) => ({ ...input, ...extra })), undefined, null, 'x', []]
    // One look at the database for all of them, because it is slow
    const answers = await unchanged(async () => {
      const all: unknown[] = []
      for (const raw of inputs) all.push([raw, result(await action(raw))])
      return all
    })
    expect(answers).toEqual(inputs.map((raw) => [raw, 'academics.staleData']))
    expect(refresh).not.toHaveBeenCalled()

    if (teacher) await logIn(s.teacher)
    let outcome = await action(input)
    if (!teacher && !outcome.success && 'warnings' in outcome) outcome = await action({ ...input, confirmed: outcome.warnings.map((group) => group.fingerprint) })
    expect(result(outcome)).toBe('saved')
    expect(refresh).toHaveBeenCalledTimes(1)
  })
}
