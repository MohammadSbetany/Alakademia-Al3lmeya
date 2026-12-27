import { setTimeout as wait } from 'node:timers/promises'
import { beforeAll, describe, expect, it } from 'vitest'
import { addClassSubject } from '@/lib/academics'
import { publishUpload } from '@/lib/books'
import { db } from '@/lib/db'
import { claimRemoval } from '@/lib/db/queries/books'
import { at, klass, subject, tally, user, year } from '../academics/world'
import { readyUpload, today, versionOf } from './world'

// Requests at the same moment

let count = 0
const newSubject = () => subject(`مادة ${++count}`)
const FIRST = { kind: 'first', title: null } as const
const TODAY = new Date().toISOString().slice(0, 10)

let otherAdmin: string
beforeAll(async () => {
  otherAdmin = await user('ADMIN')
})
const facts = async (subjectId: string) => ({
  editions: await db.bookEdition.count({ where: { subjectId } }),
  files: await db.bookFile.count({ where: { edition: { subjectId } } }),
  entries: await db.auditLog.count({ where: { action: { startsWith: 'book_' }, details: { path: ['subjectId'], equals: subjectId } } }),
})

describe('publishing at the same moment', () => {
  it('8 equal requests give 1 file and 1 entry', async () => {
    const subjectId = await newSubject()
    const { id: uploadId } = await readyUpload(subjectId)
    const version = await versionOf(subjectId)
    const ctx = await today()
    const all = await Promise.all(Array.from({ length: 8 }, () => publishUpload(ctx, { subjectId, version, uploadId, target: FIRST })))
    expect(all).toEqual(Array(8).fill({ success: true, data: { fileId: uploadId } }))
    expect(await facts(subjectId)).toEqual({ editions: 1, files: 1, entries: 1 })
  })

  it('one of two admins publishes, and the other can still use the uploaded file, 20 rounds', async () => {
    for (let round = 0; round < 20; round++) {
      const subjectId = await newSubject()
      const uploads = [await readyUpload(subjectId), await readyUpload(subjectId)]
      const version = await versionOf(subjectId)
      const ctxs = [await today(), at(otherAdmin, TODAY)]
      const both = await Promise.all(
        uploads.map(({ id }, i) => publishUpload(ctxs[i], { subjectId, version, uploadId: id, target: FIRST }))
      )
      expect(tally(both)).toEqual({ saved: 1, 'academics.staleData': 1 })
      const left = uploads[both.findIndex(({ success }) => !success)].id
      const { id: editionId } = await db.bookEdition.findFirstOrThrow({ where: { subjectId } })
      const again = await publishUpload(ctxs[0], {
        subjectId, version: await versionOf(subjectId), uploadId: left, target: { kind: 'replace', editionId },
      })
      expect(again).toEqual({ success: true, data: { fileId: left } })
      expect(await facts(subjectId)).toEqual({ editions: 1, files: 2, entries: 2 })
    }
  })

  it('an upload is either published or removed, 60 rounds', async () => {
    let removals = 0
    for (let round = 0; round < 60; round++) {
      const subjectId = await newSubject()
      const { id: uploadId } = await readyUpload(subjectId)
      const version = await versionOf(subjectId)
      const [published, removed] = await Promise.all([
        publishUpload(await today(), { subjectId, version, uploadId, target: FIRST }),
        wait((round % 20) * 0.6).then(() => claimRemoval(db, uploadId, new Date())),
      ])
      expect(published.success).toBe(!removed)
      expect((await facts(subjectId)).files).toBe(removed ? 0 : 1)
      if (removed) removals += 1
    }
    // Both orders really happened
    expect(removals).toBeGreaterThan(0)
    expect(removals).toBeLessThan(60)
  })

  it('works beside a change of a class', async () => {
    const group = await klass(await year(2030), 1, ['فقه@1'])
    const subjectId = await newSubject()
    const { id: uploadId } = await readyUpload(subjectId)
    const version = await versionOf(subjectId)
    const both = await Promise.all([
      publishUpload(await today(), { subjectId, version, uploadId, target: FIRST }),
      addClassSubject(at(otherAdmin, '2030-09-02'), {
        classId: group.id, studentIds: [], offeringId: null, subjectId, semester: 'FIRST', confirmed: [],
      }),
    ])
    expect(tally(both)).toEqual({ saved: 2 })
    expect(await db.classSubject.count({ where: { classId: group.id } })).toBe(2)
  })
})
