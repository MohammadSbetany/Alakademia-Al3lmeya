import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Role } from '@/generated/prisma/client'
import { allowedEdition, bookPlaces, editionFor, fileAccess, type Reader } from '@/lib/books'
import { db } from '@/lib/db'
import { editionsOf } from '@/lib/db/queries/books'
import { klass, member, subject, user, year } from '../academics/world'
import { newEdition, newUpload, replaceFile, uploader } from './world'

type TestEdition = Awaited<ReturnType<typeof newEdition>>

const DAY = new Date('2030-09-10')
const reader = async (role: Role): Promise<Reader> => ({ id: await user(role), role })

async function teach(teacherId: string, offeringId: string, ended = false) {
  const startedById = await uploader()
  const end = ended ? { endedOn: DAY, endedById: startedById } : {}
  await db.teacherAssignment.create({ data: { teacherId, offeringId, startedById, startedOn: DAY, ...end } })
}

const editions: Record<string, TestEdition> = {}

/** What the user gets for the current file of the edition. All three functions must agree */
async function answer(who: Reader, edition: TestEdition): Promise<'reads' | 'hidden' | 'forbidden'> {
  const { currentFileId, hiddenAt } = await db.bookEdition.findUniqueOrThrow({ where: { id: edition.id } })
  const access = await fileAccess(who, currentFileId)
  const result = access.ok ? 'reads' : access.reason
  if (result === 'updated') throw new Error('the current file cannot be out of date')
  if (access.ok) {
    expect(access.file).toEqual({ id: currentFileId, sizeBytes: 1000, pageCount: 3, editionId: edition.id })
  }

  const allowed = await allowedEdition(who, edition)
  expect(allowed?.id).toBe(result === 'forbidden' ? undefined : edition.id)
  // The caller sees that it is hidden
  expect(allowed?.hiddenAt ?? null).toEqual(allowed && hiddenAt)

  const places = await bookPlaces(who)
  if (who.role === 'ADMIN') {
    expect(places).toEqual([])
  } else {
    const all = await editionsOf(db, [edition.subjectId])
    const mine = places.filter((place) => place.subjectId === edition.subjectId)
    const inPlaces = mine.some((place) => editionFor(all, place.yearStart)?.id === edition.id)
    expect(inPlaces).toBe(result !== 'forbidden')
  }
  return result
}

/** The names of the editions that the user may read */
async function readable(who: Reader): Promise<string[]> {
  const names: string[] = []
  for (const [name, edition] of Object.entries(editions)) if ((await answer(who, edition)) === 'reads') names.push(name)
  return names
}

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
    expect(await answer(admin, editions.tafsir)).toBe('reads')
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
    expect(await answer(teacher, late)).toBe('forbidden')
  })

  it('cannot get rights from a wrong role or an unknown person', async () => {
    const teacher = await reader('TEACHER')
    await teach(teacher.id, old.o['فقه@1'])
    expect(await answer({ id: randomUUID(), role: 'TEACHER' }, editions.fiqhFirst)).toBe('forbidden')
    expect(await answer({ id: teacher.id, role: 'STUDENT' }, editions.fiqhFirst)).toBe('forbidden')
  })
})

describe('a student', () => {
  it('without a class reads nothing (5.10)', async () => {
    expect(await readable(await reader('STUDENT'))).toEqual([])
  })

  // Task 39 gives students their books. Until then the safe answer is no
  it('in a class reads nothing yet', async () => {
    const student = await reader('STUDENT')
    await member(student.id, old, old.all, '2030-09-01')
    expect(await readable(student)).toEqual([])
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
    expect(await answer(teacher, edition)).toBe('hidden')
    expect(await answer(stranger, edition)).toBe('forbidden')
    expect(await answer(admin, edition)).toBe('reads')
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
    expect(await answer(teacher, hidden)).toBe('hidden')
    expect(await answer(teacher, first)).toBe('forbidden')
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
