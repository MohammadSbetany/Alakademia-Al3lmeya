import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { compareArabic, foldText } from '@/lib/arabic'
import { db } from '@/lib/db'
import { questionKeys } from '@/lib/question-bank'

// The columns of the search in the database, against the rule in src/lib/arabic

const addUser = async (fullName: string) =>
  (await db.user.create({ data: { fullName, phoneNumber: '0599000000', idNumberHmac: randomUUID(), idNumberLast4: '0000', role: 'STUDENT' } })).id
const saved = async (id: string) => (await db.user.findUniqueOrThrow({ where: { id }, select: { searchName: true } })).searchName

describe('fold_text()', () => {
  it('gives for every character the same as foldText()', async () => {
    // Also between two letters, where a space stays. The first 65,536 characters without halves, the letters and digits
    // of formulas, and the invisible tags. Not the scripts beside them: some are newer than the tables of PostgreSQL 16,
    // as U+A7F1 is
    const wrong: string[] = []
    const blocks = [...Array.from({ length: 16 }, (_, i) => i * 0x1000), 0x1d000, 0x1e000, 0x1f000, 0xe0000]
    for (const start of blocks) {
      const rows = await db.$queryRaw<{ code: number; alone: string; between: string }[]>`
        SELECT code, fold_text(chr(code)) AS alone, fold_text('أ' || chr(code) || 'Z') AS between
        FROM generate_series(${start}::int, ${start + 0xfff}::int) code WHERE code > 0 AND code NOT BETWEEN 55296 AND 57343`
      for (const { code, alone, between } of rows) {
        if (code === 0xa7f1) continue
        const sign = String.fromCodePoint(code)
        if (alone !== foldText(sign) || between !== foldText(`أ${sign}Z`)) wrong.push(code.toString(16))
      }
    }
    expect(wrong).toEqual([])
  })

  it('gives the same for whole names', async () => {
    const names = ['  أَحْمَـد  مُصْطَفَى ٱلْعَطِيَّة ١٢ ABC ', 'ا\u0654حمد', 'مُؤْمِن رَائِد', 'ﺃﺣﻤﺪ ﷲ', '\u200fعلي\u200c\n\tJosé', '100% a_b \\', '']
    for (const name of names) {
      const [{ text }] = await db.$queryRaw<{ text: string }[]>`SELECT fold_text(${name}) AS text`
      expect(text, name).toBe(foldText(name))
    }
  })
})

describe('search_name', () => {
  it('follows the name, whoever writes it', async () => {
    const id = await addUser('أحمد مصطفى')
    expect(await saved(id)).toBe('احمد مصطفي')
    await db.user.update({ where: { id }, data: { fullName: 'آية فاطمة' } })
    expect(await saved(id)).toBe('ايه فاطمه')
    await db.$executeRaw`UPDATE users SET full_name = 'رُؤى' WHERE id = ${id}::uuid`
    expect(await saved(id)).toBe('روي')
    const subject = await db.subject.create({ data: { name: 'السيرة ١' } })
    expect(subject.searchName).toBe('السيره 1')
  })

  it('cannot be written by hand', async () => {
    const id = await addUser('أحمد')
    await expect(db.user.update({ where: { id }, data: { searchName: 'x' } })).rejects.toThrow()
    await expect(db.$executeRaw`UPDATE subjects SET search_name = 'x'`).rejects.toThrow(/can only be updated to DEFAULT/)
    expect(await saved(id)).toBe('احمد')
  })
})

it('the lists of the database and of the code have the same order', async () => {
  const words = ['أحمد', 'احمد', 'إبراهيم', 'ابراهيم', 'آدم', 'الخليل', 'بلال', 'تامر', 'هاني', 'هانئ', 'مصطفى', 'مصطفي', 'فاطمة', 'فاطمه', 'فاطم', 'مُحمد', 'محمد', 'رائد', 'رايد', 'ياسر', 'Khaled']
  const names = words.flatMap((a, i) => [`${a} ${words[(i * 5 + 3) % words.length]}`, `${a} ${words[(i * 7 + 1) % words.length]} ${i}`])
  const ids: string[] = []
  for (const name of names) ids.push(await addUser(name))
  const rows = await db.user.findMany({ where: { id: { in: ids } }, orderBy: { fullName: 'asc' }, select: { fullName: true } })
  const inOrder = rows.map(({ fullName }) => fullName)
  expect(inOrder).toEqual([...names].sort(compareArabic))
  // Beside each other, not at the end
  const first = inOrder.map((name) => foldText(name).split(' ')[0])
  expect(first.lastIndexOf('احمد') - first.indexOf('احمد')).toBe(3)
})

it('the keys of a question use the same rule, line by line', async () => {
  const { searchText } = questionKeys({ text: 'ما حُكْمُ\nالصلاة؟', options: ['سُنَّة', 'فرضٌ', 'على ١', 'رائد'] })
  expect(searchText).toBe('ما حكم الصلاه؟\nسنه\nفرض\nعلي 1\nرايد')
})
