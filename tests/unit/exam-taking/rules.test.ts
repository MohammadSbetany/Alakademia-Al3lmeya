import { describe, expect, it } from 'vitest'
import { contentTag, inOrder, shuffled } from '@/lib/exams/attempt-rules'
import { checkIntroAnswers } from '@/lib/exams/intro-answers'
import { mayAsk } from '@/lib/exams/request-limit'

const day = (n: number) => new Date(Date.UTC(2026, 10, n))
const options = [1, 2, 3, 4].map((key) => ({ key, text: `${key}` }))
const question = (id: string, added = 1) => ({ id, options, addedAt: day(added) })
const START = { questionOrder: ['c', 'a', 'b'], optionSeed: null }
const ids = (list: { id: string }[]) => list.map(({ id }) => id).join('')

describe('the order of an attempt', () => {
  it('is the one of the start, whatever the order in the exam is', () => {
    expect(ids(inOrder(START, ['a', 'b', 'c'].map((id) => question(id))))).toBe('cab')
  })

  it('puts a returned question back, and new ones last by their time and then their ID', () => {
    expect(ids(inOrder(START, ['b', 'c'].map((id) => question(id))))).toBe('cb') // `a` is removed
    const later = inOrder(START, [question('x', 5), question('b'), question('z', 3), question('a'), question('y', 3), question('c')])
    expect(ids(later)).toBe('cabyzx')
    expect(later.map(({ added }) => added)).toEqual([false, false, false, true, true, true])
    expect(later[0]).not.toHaveProperty('addedAt')
  })

  it('gives the same options for the same seed, and mixes them', () => {
    const orderOf = (optionSeed: string | null, id = 'a') =>
      inOrder({ questionOrder: [id], optionSeed }, [question(id)])[0].options.map(({ key }) => key).join('')
    expect(orderOf(null)).toBe('1234')
    expect(orderOf('seed')).toBe(orderOf('seed'))
    const orders = new Set(Array.from({ length: 1000 }, (_, i) => orderOf(`seed ${i}`)))
    expect(orders.size).toBe(24) // Every order is possible
    expect(new Set(Array.from({ length: 50 }, (_, i) => orderOf('seed', `q${i}`))).size).toBeGreaterThan(5)
  })

  it('is mixed with equal chances', () => {
    const counts = new Map<string, number>()
    for (let i = 0; i < 6000; i++) {
      const order = shuffled(['a', 'b', 'c']).join('')
      counts.set(order, (counts.get(order) ?? 0) + 1)
    }
    expect(counts.size).toBe(6)
    for (const count of counts.values()) expect(Math.abs(count - 1000)).toBeLessThan(200)
  })
})

describe('the sign of the content', () => {
  const rows = [{ id: 'a', points: '1', textCorrectedAt: null }, { id: 'b', points: '2.5', textCorrectedAt: null }]

  it('does not depend on the order', () => {
    expect(contentTag(rows)).toHaveLength(16)
    expect(contentTag([...rows].reverse())).toBe(contentTag(rows))
  })

  it('changes with a question, its points and its text', () => {
    const others = [
      rows.slice(1),
      [...rows, { id: 'c', points: '1', textCorrectedAt: null }],
      [{ ...rows[0], points: '1.5' }, rows[1]],
      [{ ...rows[0], textCorrectedAt: day(1) }, rows[1]],
      [{ ...rows[0], textCorrectedAt: day(2) }, rows[1]],
    ]
    expect(new Set([rows, ...others].map(contentTag)).size).toBe(6)
  })
})

describe('the answers before the exam', () => {
  const open = { id: 'open', type: 'OPEN' as const, boxes: [], required: true }
  const boxes = { id: 'boxes', type: 'CHECKBOXES' as const, boxes: ['x', 'y'], required: true }
  const free = { ...open, id: 'free', required: false }
  const check = (text: string | null, picked: number[] = [0], other = '') =>
    checkIntroAnswers([open, boxes, free], [
      { id: 'open', text, boxes: [] }, { id: 'boxes', text: null, boxes: picked }, { id: 'free', text: other, boxes: [] },
    ])

  it('keeps only real answers, and every box once', () => {
    expect(check(' a\r\nb <b> ', [1, 0, 1])).toEqual({
      success: true, data: [{ questionId: 'open', text: 'a\nb <b>', boxes: [] }, { questionId: 'boxes', text: null, boxes: [0, 1] }],
    })
    expect(checkIntroAnswers([], [])).toEqual({ success: true, data: [] })
  })

  it('marks every required question without an answer', () => {
    const missing = [{ id: 'open', error: 'examIntroAnswers.missing' }, { id: 'boxes', error: 'examIntroAnswers.missing' }]
    for (const empty of [null, '', ' \n', '\u200f']) {
      expect(check(empty, [])).toMatchObject({ success: false, error: 'examIntroAnswers.missing', refused: missing })
    }
  })

  it('accepts 1,000 characters and refuses 1,001, also where no answer is required', () => {
    expect(check('😀'.repeat(1000)).success).toBe(true)
    const refused = [{ id: 'free', error: 'examIntroAnswers.tooLong' }]
    expect(check('x', [0], 'ا'.repeat(1001))).toMatchObject({ error: 'examIntroAnswers.tooLong', refused })
  })

  it.each([
    ['no answers', []],
    ['another question', [{ id: 'other', text: 'x', boxes: [] }]],
    ['one more', [{ id: 'open', text: 'x', boxes: [] }, { id: 'boxes', text: null, boxes: [0] }]],
  ])('is not saved for another list: %s', (_case, input) => {
    expect(checkIntroAnswers([open], input)).toMatchObject({ success: false, error: 'academics.staleData' })
  })

  it('is not saved for the same questions in another order', () => {
    const other = { ...open, id: 'other' }
    const swapped = [{ id: 'other', text: 'x', boxes: [] }, { id: 'open', text: 'y', boxes: [] }]
    expect(checkIntroAnswers([open, other], swapped)).toMatchObject({ success: false, error: 'academics.staleData' })
  })

  it.each([['a box that does not exist', 'x', [2]], ['a zero byte', 'a\0b', [0]], ['half a character', 'a\ud800', [0]]])(
    'refuses %s',
    (_case, text, picked) => {
      expect(check(text, picked)).toMatchObject({ success: false, error: 'academics.staleData' })
    }
  )
})

it('a student has 120 requests in a minute', () => {
  const minute = 60_000 * 1000
  const ask = (now: number, student = 'a') => mayAsk(student, now)
  expect(Array.from({ length: 120 }, (_, i) => ask(minute + i)).every(Boolean)).toBe(true)
  expect(ask(minute + 59_999)).toBe(false)
  expect(ask(minute + 59_999, 'b')).toBe(true)
  expect(ask(minute + 60_000)).toBe(true)
})

it('a request that began in the last minute gives nobody 120 new ones', () => {
  const minute = 60_000 * 2000
  for (let i = 0; i < 120; i++) mayAsk('a', minute)
  // Checking the session took this one over the edge of the minute
  mayAsk('b', minute - 1)
  expect(mayAsk('a', minute)).toBe(false)
  // The clock of the server was set back: the students must not wait until it is there again
  expect(mayAsk('a', minute - 3_600_000)).toBe(true)
})
