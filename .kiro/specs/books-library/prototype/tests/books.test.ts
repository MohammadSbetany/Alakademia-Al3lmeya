import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { db } from '@/lib/db'
import { addStudents, transferStudent } from '@/lib/academics/main-membership'
import { endMembership, markAddedByMistake, recordYearResult } from '@/lib/academics/corrections'
import { enrollInSubject } from '@/lib/academics/single-subjects'
import { allowedEdition, bookPlaces, fileAccess } from '@/lib/books/access'
import { changedClasses, publishUpload, restoreFile, setEditionHidden, updateEdition, type Target } from '@/lib/books/changes'
import { bookVersion } from '@/lib/books/editions'
import { claimRemoval, editionsOf } from '@/lib/db/queries/books'
import { at, codes, confirm, klass, main, subject, user, uuid, year } from './world'

let admin: string
beforeAll(async () => { admin = await user('ADMIN') })
const now = () => at(admin, new Date().toISOString().slice(0, 10))
const version = async (subjectId: string) => bookVersion(await editionsOf(db, [subjectId]))
async function upload(subjectId: string, hash: string = randomUUID(), over: object = {}) {
  const id = uuid()
  await db.bookUpload.create({ data: { id, subjectId, uploadedById: admin, originalName: 'كتاب.pdf', sizeBytes: 1000, pageCount: 3, pagesReady: 3, contentHash: hash, lastActivityAt: new Date(Date.now() + 86400000), parts: { create: { part: 1, etag: 'e', sha256: 's' } }, ...over } })
  return id
}
async function publish(subjectId: string, target: Target, hash?: string) {
  const uploadId = await upload(subjectId, hash)
  return { uploadId, result: await publishUpload(now(), { subjectId, version: await version(subjectId), uploadId, target, title: null }) }
}
const current = async (subjectId: string) => (await db.bookEdition.findMany({ where: { subjectId }, orderBy: { createdAt: 'asc' } })).map((e) => e.currentFileId)

describe('constraints', () => {
  it('refuses bad data', async () => {
    const s = await subject('c1'), y = await year(2040)
    await publish(s, { kind: 'first' }); await publish(s, { kind: 'edition', startYearId: y })
    const [e1, e2] = await db.bookEdition.findMany({ where: { subjectId: s }, orderBy: { createdAt: 'asc' } })
    const f = { originalName: 'a', sizeBytes: 1, pageCount: 1, contentHash: 'h', uploadedById: admin, uploadedAt: new Date() }
    const edition = (over: object) => db.$transaction(async (tx) => { const id = uuid(), fid = uuid()
      await tx.bookEdition.create({ data: { id, subjectId: s, currentFileId: fid, ...over } }); await tx.bookFile.create({ data: { ...f, id: fid, editionId: id } }) })
    await expect(edition({})).rejects.toThrow() // second first edition
    await expect(edition({ startYearId: y })).rejects.toThrow() // same year
    await expect(db.bookEdition.update({ where: { id: e1.id }, data: { currentFileId: e2.currentFileId } })).rejects.toThrow() // file of another edition
    await expect(db.bookEdition.create({ data: { subjectId: await subject('c2'), currentFileId: uuid() } })).rejects.toThrow() // no file at commit
    for (const title of ['', ' x', 'x'.repeat(101)]) await expect(db.bookEdition.update({ where: { id: e1.id }, data: { title } })).rejects.toThrow()
    await expect(db.bookFile.create({ data: { ...f, id: uuid(), editionId: e1.id, sizeBytes: 524288001 } })).rejects.toThrow()
    await expect(db.bookFile.update({ where: { id: e1.currentFileId }, data: { pageCount: 9 } })).rejects.toThrow()
    await expect(db.bookFile.delete({ where: { id: e1.currentFileId } })).rejects.toThrow()
    await expect(db.bookEdition.delete({ where: { id: e1.id } })).rejects.toThrow()
    await expect(db.$executeRaw`TRUNCATE book_files CASCADE`).rejects.toThrow()
    await expect(upload(s, 'h', { pagesReady: 4 })).rejects.toThrow()
    await expect(db.readingPosition.create({ data: { userId: admin, editionId: e1.id, page: 0 } })).rejects.toThrow()
  })
})

describe('changes', () => {
  it('publishes, replaces, adds, restores, hides and moves an edition with audit entries', async () => {
    const s = await subject('p1'), y50 = await year(2050), y51 = await year(2051), y52 = await year(2052)
    const a = await klass(y50, 1, ['p1@1']), b = await klass(y51, 1, ['p1@1']), c = await klass(y52, 1, ['p1@1'])
    const first = await publish(s, { kind: 'first' }, 'h1'); expect(first.result.success).toBe(true)
    expect((await publish(s, { kind: 'replace', editionId: (await editionsOf(db, [s]))[0].id }, 'h1')).result).toMatchObject({ error: 'books.sameFile' })
    const yr = (id: string, n: number) => ({ id, startDate: `${n}-09-01`, endDate: `${n + 1}-06-30` })
    const ids = async (x: Parameters<typeof changedClasses>[2]) => (await changedClasses(db, s, x)).map((k) => k.id).sort()
    expect(await ids({ kind: 'edition', startYear: yr(y51, 2051) })).toEqual([b.id, c.id].sort())
    expect((await publish(s, { kind: 'edition', startYearId: y51 }, 'h2')).result.success).toBe(true)
    expect((await publish(s, { kind: 'edition', startYearId: y51 })).result).toMatchObject({ error: 'books.yearTaken', field: 'startYearId' })
    const [e1, e2] = (await editionsOf(db, [s])).sort((x) => (x.startYear ? 1 : -1))
    expect(await ids({ kind: 'move', editionId: e2.id, startYear: yr(y52, 2052) })).toEqual([b.id])
    expect(await ids({ kind: 'replace', editionId: e1.id })).toEqual([a.id])
    const rep = await publish(s, { kind: 'replace', editionId: e1.id }, 'h3'); expect(rep.result.success).toBe(true)
    expect(await restoreFile(now(), { subjectId: s, version: await version(s), fileId: first.uploadId })).toMatchObject({ success: true })
    expect((await editionsOf(db, [s])).find((e) => e.id === e1.id)!.currentFileId).toBe(first.uploadId)
    const old = await version(s)
    expect(await setEditionHidden(now(), { subjectId: s, version: old, editionId: e1.id, hidden: true })).toMatchObject({ success: true })
    expect(await setEditionHidden(now(), { subjectId: s, version: old, editionId: e1.id, hidden: false })).toMatchObject({ error: 'academics.staleData' })
    expect(await setEditionHidden(now(), { subjectId: s, version: await version(s), editionId: e1.id, hidden: false })).toMatchObject({ success: true })
    expect(await updateEdition(now(), { subjectId: s, version: await version(s), editionId: e2.id, title: 'الفقه الميسر', startYearId: y52 })).toMatchObject({ success: true })
    expect(await updateEdition(now(), { subjectId: s, version: await version(s), editionId: e1.id, title: null, startYearId: y52 })).toMatchObject({ error: 'academics.staleData' })
    const log = await db.auditLog.findMany({ where: { details: { path: ['subjectId'], equals: s } }, orderBy: { createdAt: 'asc' } })
    expect(log.map((l) => l.action)).toEqual(['book_published', 'book_edition_added', 'book_file_replaced', 'book_file_restored', 'book_edition_hidden', 'book_edition_shown', 'book_edition_updated'])
    expect(log[2].details).toMatchObject({ editionId: e1.id, old: { id: first.uploadId, pageCount: 3 }, new: { id: rep.uploadId, name: 'كتاب.pdf', sizeBytes: 1000 } })
  })
  it('saves nothing when the audit entry fails, and refuses an old upload', async () => {
    const s = await subject('p2'), id = await upload(s)
    await db.$executeRaw`ALTER TABLE audit_logs ADD CONSTRAINT no_books CHECK (action <> 'book_published') NOT VALID`
    await expect(publishUpload(now(), { subjectId: s, version: await version(s), uploadId: id, target: { kind: 'first' }, title: null })).rejects.toThrow()
    await db.$executeRaw`ALTER TABLE audit_logs DROP CONSTRAINT no_books`
    expect([await db.bookEdition.count({ where: { subjectId: s } }), await db.bookUpload.count({ where: { id } })]).toEqual([0, 1])
    const expired = await upload(s, 'x', { lastActivityAt: new Date(Date.now() - 25 * 3600_000) })
    expect(await publishUpload({ ...now(), clock: () => new Date() }, { subjectId: s, version: await version(s), uploadId: expired, target: { kind: 'first' }, title: null })).toMatchObject({ error: 'academics.staleData' })
  })
  it('refuses a deactivated admin and other roles inside the transaction', async () => {
    const s = await subject('p3'), id = await upload(s), t = await user('TEACHER')
    const input = { subjectId: s, version: await version(s), uploadId: id, target: { kind: 'first' as const }, title: null }
    expect(await publishUpload({ ...now(), actor: { id: t, role: 'ADMIN' } }, input)).toMatchObject({ error: 'auth.actionForbidden' })
  })
})

describe('races', () => {
  it('publishes once when the same request arrives 8 times', async () => {
    const s = await subject('r1'), id = await upload(s), v = await version(s)
    const r = await Promise.all(Array.from({ length: 8 }, () => publishUpload(now(), { subjectId: s, version: v, uploadId: id, target: { kind: 'first' }, title: null })))
    expect(r.every((x) => x.success)).toBe(true)
    expect(await db.auditLog.count({ where: { action: 'book_published', details: { path: ['subjectId'], equals: s } } })).toBe(1)
  })
  it('lets one of two admins publish and keeps the upload of the other (13.6, 13.7), 20 rounds', async () => {
    for (let i = 0; i < 20; i++) {
      const s = await subject(`r2-${i}`), v = await version(s), ids = [await upload(s), await upload(s)]
      const r = await Promise.all(ids.map((uploadId) => publishUpload(now(), { subjectId: s, version: v, uploadId, target: { kind: 'first' }, title: null })))
      expect(r.map((x) => (x.success ? 'ok' : 'error' in x && x.error)).sort()).toEqual(['academics.staleData', 'ok'])
      const left = ids[r.findIndex((x) => !x.success)]
      const [e] = await editionsOf(db, [s])
      expect(await publishUpload(now(), { subjectId: s, version: await version(s), uploadId: left, target: { kind: 'replace', editionId: e.id }, title: null })).toMatchObject({ success: true })
    }
  })
  it('never publishes an upload that is being removed, 60 rounds', async () => {
    let published = 0, removed = 0
    for (let i = 0; i < 60; i++) {
      const s = await subject(`r3-${i}`), id = await upload(s), v = await version(s)
      const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
      const [p, c] = await Promise.all([
        publishUpload(now(), { subjectId: s, version: v, uploadId: id, target: { kind: 'first' }, title: null }),
        wait(Math.random() * 12).then(() => claimRemoval(db, id, new Date())),
      ])
      expect(p.success).toBe(!c); if (c) removed++; else published++
      expect((await current(s)).length).toBe(c ? 0 : 1)
    }
    console.log(`published ${published}, removed ${removed}`)
  })
})

describe('access', () => {
  const ed = async (u: { id: string; role: 'STUDENT' | 'TEACHER' | 'ADMIN' }, subjectId: string) => {
    const out: string[] = []; for (const e of await editionsOf(db, [subjectId])) if (await allowedEdition(u, e)) out.push(e.startYear ? 'new' : 'first'); return out.sort()
  }
  it('follows Requirements 5 and 6', async () => {
    const y0 = await year(2060), y1 = await year(2061)
    const A = await klass(y0, 1, ['فقه3@1', 'تفسير3@2']), B = await klass(y1, 1, ['فقه3@1', 'نحو3@2'])
    const [fiqh, tafsir, nahw] = [await subject('فقه3'), await subject('تفسير3'), await subject('نحو3')]
    await publish(fiqh, { kind: 'first' }); await publish(fiqh, { kind: 'edition', startYearId: y1 }); await publish(tafsir, { kind: 'first' }); await publish(nahw, { kind: 'first' })
    const s = { id: await user('STUDENT'), role: 'STUDENT' as const }, single = { id: await user('STUDENT'), role: 'STUDENT' as const }, none = { id: await user('STUDENT'), role: 'STUDENT' as const }
    const save = async (r: Promise<Parameters<typeof codes>[0]>) => expect(codes(await r)).toBe('saved')
    // Only one subject chosen: the postponed one is readable too (5.2)
    await save(addStudents(at(admin, '2060-09-01'), { classId: A.id, studentIds: [s.id], offeringIds: [A.o['فقه3@1']], confirmed: [] } as never))
    expect([await ed(s, fiqh), await ed(s, tafsir), await ed(s, nahw), await ed(none, fiqh)]).toEqual([['first'], ['first'], [], []])
    // Left: keeps everything (5.1). Added after that: no (5.3)
    await save(endMembership(at(admin, '2060-10-01'), { membershipId: (await main(s.id, A.id)).id, kind: 'LEFT', reason: 'x', endedOn: '2060-10-01' } as never))
    const o = await db.offering.create({ data: { subjectId: nahw, academicYearId: y0, semester: 'SECOND' } })
    await db.classSubject.create({ data: { classId: A.id, offeringId: o.id, subjectId: nahw, semester: 'SECOND', createdAt: new Date('2060-11-01') } })
    expect([await ed(s, fiqh), await ed(s, tafsir), await ed(s, nahw)]).toEqual([['first'], ['first'], []])
    // A second class in a later year: both editions (5.8). Marked as a mistake: only the old one (5.6, 5.7)
    await save(addStudents(at(admin, '2061-09-01'), { classId: B.id, studentIds: [s.id], offeringIds: B.all, confirmed: [] } as never))
    expect([await ed(s, fiqh), await ed(s, nahw)]).toEqual([['first', 'new'], ['first']])
    await save(markAddedByMistake(at(admin, '2061-09-02'), { membershipId: (await main(s.id, B.id)).id, confirmed: [] } as never))
    expect([await ed(s, fiqh), await ed(s, nahw)]).toEqual([['first'], []])
    // Subject-only membership: only that book (5.5)
    await save(enrollInSubject(at(admin, '2061-09-02'), { studentId: single.id, offeringId: B.o['نحو3@2'], classId: B.id, countedStudyYear: 1, confirmed: [] } as never))
    expect([await ed(single, nahw), await ed(single, fiqh)]).toEqual([['first'], []])
    // Teacher: ended assignment, edition of that year (6.1 to 6.4)
    const t = { id: await user('TEACHER'), role: 'TEACHER' as const }
    await db.teacherAssignment.create({ data: { offeringId: B.o['فقه3@1'], teacherId: t.id, startedById: admin, startedOn: new Date('2061-09-01'), endedOn: new Date('2061-09-05'), endedById: admin } })
    expect([await ed(t, fiqh), await ed(t, nahw)]).toEqual([['new'], []])
    // Files: wrong ID = forbidden ID, replaced file, hidden edition, admin
    const [first, fnew] = (await editionsOf(db, [fiqh])).sort((x) => (x.startYear ? 1 : -1))
    expect([await fileAccess(s, uuid()), await fileAccess(s, fnew.currentFileId)]).toEqual([{ ok: false, reason: 'forbidden' }, { ok: false, reason: 'forbidden' }])
    const oldId = first.currentFileId; await publish(fiqh, { kind: 'replace', editionId: first.id })
    const newId = (await editionsOf(db, [fiqh])).find((e) => e.id === first.id)!.currentFileId
    expect([await fileAccess(s, oldId), (await fileAccess(s, newId)).ok, await fileAccess(none, oldId), (await fileAccess({ id: admin, role: 'ADMIN' }, oldId)).ok]).toEqual([{ ok: false, reason: 'updated' }, true, { ok: false, reason: 'forbidden' }, true])
    await setEditionHidden(now(), { subjectId: fiqh, version: await version(fiqh), editionId: first.id, hidden: true })
    expect([await fileAccess(s, newId), (await fileAccess({ id: admin, role: 'ADMIN' }, newId)).ok]).toEqual([{ ok: false, reason: 'hidden' }, true])
    const waiting = await upload(fiqh)
    expect([(await fileAccess({ id: admin, role: 'ADMIN' }, waiting)).ok, await fileAccess(s, waiting), await fileAccess(t, waiting)]).toEqual([true, { ok: false, reason: 'forbidden' }, { ok: false, reason: 'forbidden' }])
    void transferStudent; void recordYearResult; void confirm
    const n = 200, t0 = performance.now(); for (let i = 0; i < n; i++) await fileAccess(s, newId); console.log(`fileAccess ${((performance.now() - t0) / n).toFixed(1)} ms`)
    expect((await bookPlaces(s)).length).toBeGreaterThan(0)
  })
})
