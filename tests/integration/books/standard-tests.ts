import { expect, it } from 'vitest'
import type { ChangeContext, Outcome } from '@/lib/academics'
import { db } from '@/lib/db'
import { codes, user } from '../academics/world'
import { booksUnchanged, today, versionOf } from './world'

type Change = (ctx: ChangeContext, version: string) => Promise<Outcome<unknown>>

/** What holds for every change of a book. `prepare` makes a new subject and a change that can be saved */
export function itIsASafeChange(prepare: () => Promise<{ subjectId: string; change: Change }>) {
  it('saves nothing when its audit entry cannot be saved', async () => {
    const { subjectId, change } = await prepare()
    const version = await versionOf(subjectId)
    const ctx = { ...(await today()), ipAddress: '\u0000' } // PostgreSQL cannot store this character
    await booksUnchanged(() => expect(change(ctx, version)).rejects.toThrow())
    expect(codes(await change(await today(), version))).toBe('saved')
  })

  it('refuses a user who is not an active admin any more', async () => {
    const { subjectId, change } = await prepare()
    const version = await versionOf(subjectId)
    const former = await user('ADMIN')
    await db.user.update({ where: { id: former }, data: { deactivatedAt: new Date() } })
    for (const id of [former, await user('TEACHER'), await user('STUDENT')]) {
      const ctx = { ...(await today()), actor: { id, role: 'ADMIN' as const } }
      expect(codes(await booksUnchanged(() => change(ctx, version)))).toBe('auth.actionForbidden')
    }
  })

  it('changes nothing after another admin changed the book', async () => {
    const { change } = await prepare()
    expect(codes(await booksUnchanged(async () => change(await today(), '0'.repeat(64))))).toBe('academics.staleData')
  })
}
