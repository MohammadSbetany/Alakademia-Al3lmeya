import { describe, expect, it } from 'vitest'
import { examPath, readExamId } from '@/lib/auth/exam-link'

const ID = '3f2b8c1e-5d4a-4e6f-8a7b-9c0d1e2f3a4b'

describe('the exam to which a login returns', () => {
  it('is read from exactly one ID, and the address is built again', () => {
    expect(readExamId(ID)).toBe(ID)
    expect(readExamId(ID.toUpperCase())).toBe(ID)
    expect(examPath(ID)).toBe(`/exams/${ID}`)
  })

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['an empty text', ''],
    ['a word', 'dashboard'],
    ['a number', 42],
    ['two values', [ID, ID]],
    ['a list with one value', [ID]],
    ['an object that looks like an ID', { toString: () => ID }],
    ['a file', new File([ID], ID)],
    ['the address of the exam', `/exams/${ID}`],
    ['another site', 'https://example.org'],
    ['another site with an ID', `https://example.org/exams/${ID}`],
    ['another site without a protocol', `//example.org/${ID}`],
    ['another site with backslashes', `/\\example.org/${ID}`],
    ['a script', `javascript:alert(1)//${ID}`],
    ['an encoded address', `%2F%2Fexample.org%2F${ID}`],
    ['an address encoded two times', `%252F%252Fexample.org`],
    ['an ID with a path before it', `../${ID}`],
    ['an ID with a path after it', `${ID}/../../admin/dashboard`],
    ['an ID with an encoded path', `${ID}%2F..%2F..%2Fadmin`],
    ['an ID with a question mark', `${ID}?x=1`],
    ['an ID with a user name', `${ID}@example.org`],
    ['an ID with a space', ` ${ID}`],
    ['an ID with a new line', `${ID}\n`],
    ['an ID with a header', `${ID}\r\nLocation: https://example.org`],
    ['an ID without hyphens', ID.replaceAll('-', '')],
    ['an ID with Arabic digits', ID.replace('3', '٣')],
  ])('ignores %s', (_case, value) => {
    expect(readExamId(value)).toBeNull()
  })
})
