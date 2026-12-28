import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { allowedEdition, bookPlaces, fileAccess, fileBook, type Reader } from '@/lib/books'
import { db } from '@/lib/db'
import { klass, subject, year } from '../academics/world'
import {
  bookAnswer, newEdition, newUpload, readable as readableOf, reader, replaceFile, teach, uploader, type TestEdition,
} from './world'

// Teachers and admin. The students are in access-students.test.ts

const editions: Record<string, TestEdition> = {}
const readable = (who: Reader) => readableOf(who, editions)

let admin: Reader
let old: Awaited<ReturnType<typeof klass>>
let recent: typeof old

beforeAll(async () => {
  admin = { id: await uploader(), role: 'ADMIN' }
  const [y2030, y2031, y2032] = [await year(2030), await year(2031), await year(2032)]
  old = await klass(y2030, 1, ['فقه@1', 'نحو@2'])
  recent = await klass(y2032, 1, ['فقه@1', 'نحو@2', 'تفسير@1', 'سيرة@2'])
  // Two editions: the first one, and one from 2031 on. No offering is in 2031
  editions.fiqhFirst = await newEdition(await subject('فقه'))
  editions.fiqh2031 = await newEdition(await subject('فقه'), { startYearId: y2031 })
  editions.nahw = await newEdition(await subject('نحو'))
  editions.tafsir = await newEdition(await subject('تفسير'))
  // Without a class and an offering
  editions.hadith = await newEdition(await subject('حديث'))
})

describe('a teacher', () => {
  it('reads the book of each offering, in both semesters, in the edition of its year', async () => {
    const teacher = await reader('TEACHER')
    expect(await readable(teacher)).toEqual([])
    await teach(teacher.id, old.o['فقه@1'])
    expect(await readable(teacher)).toEqual(['fiqhFirst'])
    await teach(teacher.id, old.o['نحو@2'])
    expect(await readable(teacher)).toEqual(['fiqhFirst', 'nahw'])
  })

  it('reads two editions after teaching the subject in two years', async () => {
    const teacher = await reader('TEACHER')
    await teach(teacher.id, recent.o['فقه@1'])
    expect(await readable(teacher)).toEqual(['fiqh2031'])
    await teach(teacher.id, old.o['فقه@1'])
    expect(await readable(teacher)).toEqual(['fiqhFirst', 'fiqh2031'])
  })

  it('keeps the book after the assignment ended', async () => {
    const teacher = await reader('TEACHER')
    await teach(teacher.id, recent.o['تفسير@1'], true)
    expect(await readable(teacher)).toEqual(['tafsir'])
  })

  it('has the same books after the account was deactivated and active again', async () => {
    const teacher = await reader('TEACHER')
    await teach(teacher.id, old.o['نحو@2'])
    const set = (deactivatedAt: Date | null) => db.user.update({ where: { id: teacher.id }, data: { deactivatedAt } })
    await set(new Date())
    await set(null)
    expect(await readable(teacher)).toEqual(['nahw'])
  })

  it('reads the book of a subject that was stopped (1.9)', async () => {
    const teacher = await reader('TEACHER')
    await teach(teacher.id, recent.o['تفسير@1'])
    const stop = (stoppedAt: Date | null) =>
      db.subject.update({ where: { id: editions.tafsir.subjectId }, data: { stoppedAt } })
    await stop(new Date())
    expect(await readable(teacher)).toEqual(['tafsir'])
    expect(await bookAnswer(admin, editions.tafsir)).toBe('reads')
    await stop(null)
  })

  it('gets no book of a colleague, and nothing for a subject without a book', async () => {
    const [teacher, colleague] = [await reader('TEACHER'), await reader('TEACHER')]
    await teach(colleague.id, old.o['فقه@1'])
    await teach(teacher.id, recent.o['سيرة@2'])
    expect(await readable(teacher)).toEqual([])
    expect(await bookPlaces(teacher)).toEqual([
      { subjectId: await subject('سيرة'), yearStart: '2032-09-01', classId: null },
    ])
  })

  it('gets no edition that starts after the year of the offering', async () => {
    const teacher = await reader('TEACHER')
    const late = await newEdition(await subject('سيرة'), { startYearId: await year(2033) })
    await teach(teacher.id, recent.o['سيرة@2'])
    expect(await bookAnswer(teacher, late)).toBe('forbidden')
  })

  it('cannot get rights from a wrong role or an unknown person', async () => {
    const teacher = await reader('TEACHER')
    await teach(teacher.id, old.o['فقه@1'])
    expect(await bookAnswer({ id: randomUUID(), role: 'TEACHER' }, editions.fiqhFirst)).toBe('forbidden')
    expect(await bookAnswer({ id: teacher.id, role: 'STUDENT' }, editions.fiqhFirst)).toBe('forbidden')
    // The page with one file is only for admin, also for a file that the teacher may read
    expect(await fileBook(teacher, editions.fiqhFirst.fileId)).toBeNull()
    expect(await fileBook(admin, editions.fiqhFirst.fileId)).not.toBeNull()
  })
})

describe('admin', () => {
  it('reads every book, without being a teacher', async () => {
    expect(await readable(admin)).toEqual(Object.keys(editions))
  })

  it('reads a checked upload, and no other one', async () => {
    const teacher = await reader('TEACHER')
    await teach(teacher.id, old.o['فقه@1'])
    const subjectId = await subject('فقه')
    const checked = await newUpload(subjectId, { pageCount: 5, pagesReady: 5, contentHash: 'hash' })
    expect(await fileAccess(admin, checked.id)).toEqual({
      ok: true, file: { id: checked.id, sizeBytes: 1000, pageCount: 5, editionId: null },
    })

    const others = [
      await newUpload(subjectId),
      await newUpload(subjectId, { pageCount: 5, pagesReady: 4 }),
      await newUpload(subjectId, { pageCount: 5, pagesReady: 5, removedAt: new Date() }),
    ]
    const forbidden = { ok: false, reason: 'forbidden' }
    for (const { id } of others) expect(await fileAccess(admin, id)).toEqual(forbidden)
    // Not published yet (2.11), also for a teacher of the subject
    for (const role of ['TEACHER', 'STUDENT'] as const) {
      expect(await fileAccess({ id: teacher.id, role }, checked.id)).toEqual(forbidden)
    }
  })
})

describe('hidden editions and replaced files', () => {
  it('have the order: forbidden, hidden, updated', async () => {
    const subjectId = await subject('عقيدة')
    const { o } = await klass(await year(2040), 1, ['عقيدة@1'])
    const edition = await newEdition(subjectId)
    const [teacher, stranger] = [await reader('TEACHER'), await reader('TEACHER')]
    await teach(teacher.id, o['عقيدة@1'])
    const everyone = async (fileId: string) => {
      const answers = [teacher, stranger, admin].map(async (who) => {
        const access = await fileAccess(who, fileId)
        return access.ok ? 'reads' : access.reason
      })
      return Promise.all(answers)
    }
    expect(await everyone(edition.fileId)).toEqual(['reads', 'forbidden', 'reads'])

    const current = await replaceFile(edition.id)
    expect(await everyone(edition.fileId)).toEqual(['updated', 'forbidden', 'reads'])
    expect(await everyone(current)).toEqual(['reads', 'forbidden', 'reads'])

    await db.bookEdition.update({ where: { id: edition.id }, data: { hiddenAt: new Date() } })
    expect(await everyone(edition.fileId)).toEqual(['hidden', 'forbidden', 'reads'])
    expect(await everyone(current)).toEqual(['hidden', 'forbidden', 'reads'])
    expect(await bookAnswer(teacher, edition)).toBe('hidden')
    expect(await bookAnswer(stranger, edition)).toBe('forbidden')
    expect(await bookAnswer(admin, edition)).toBe('reads')
  })

  // 4.13: the hidden edition is not replaced by an older one
  it('do not open another edition', async () => {
    const subjectId = await subject('تجويد')
    const y2050 = await year(2050)
    const { o } = await klass(y2050, 1, ['تجويد@1'])
    const first = await newEdition(subjectId)
    const hidden = await newEdition(subjectId, { startYearId: y2050, hiddenAt: new Date() })
    const teacher = await reader('TEACHER')
    await teach(teacher.id, o['تجويد@1'])
    expect(await bookAnswer(teacher, hidden)).toBe('hidden')
    expect(await bookAnswer(teacher, first)).toBe('forbidden')
  })
})

describe('an ID', () => {
  it('that does not exist gives the same answer as the book of somebody else (7.5)', async () => {
    const teacher = await reader('TEACHER')
    await teach(teacher.id, old.o['نحو@2'])
    const { id, fileId, subjectId } = editions.hadith
    const strange = [randomUUID(), '', 'x', "' OR 1=1 --", '../../etc/passwd', '\0', `${fileId} `]
    for (const who of [teacher, await reader('STUDENT')]) {
      const other = await fileAccess(who, fileId)
      expect(other).toEqual({ ok: false, reason: 'forbidden' })
      for (const unknown of strange) expect(await fileAccess(who, unknown)).toEqual(other)
      expect(await allowedEdition(who, { id, subjectId })).toBeNull()
      for (const unknown of strange) {
        expect(await allowedEdition(who, { id: unknown, subjectId })).toBeNull()
        expect(await allowedEdition(who, { id, subjectId: unknown })).toBeNull()
      }
    }
    for (const unknown of strange) {
      expect(await fileAccess(admin, unknown)).toEqual({ ok: false, reason: 'forbidden' })
      expect(await allowedEdition(admin, { id: unknown, subjectId })).toBeNull()
    }
  })

  it('of an edition does not work with the subject of another one', async () => {
    const teacher = await reader('TEACHER')
    await teach(teacher.id, old.o['نحو@2'])
    const mixed = { id: editions.hadith.id, subjectId: editions.nahw.subjectId }
    expect(await allowedEdition(teacher, mixed)).toBeNull()
    expect(await allowedEdition(admin, mixed)).toBeNull()
  })
})
