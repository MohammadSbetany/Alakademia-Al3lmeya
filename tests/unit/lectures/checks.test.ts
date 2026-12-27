import { describe, expect, it } from 'vitest'
import type { Clash, Planned } from '@/lib/db/queries/lectures'
import { findProblems, lectureWarnings } from '@/lib/lectures/checks'

const semester = { start: '2030-09-01', end: '2031-01-15' }
const offerings = new Map([
  ['o1', { subject: 'Fiqh', semester }],
  ['o2', { subject: 'Grammar', semester: { start: '2031-02-01', end: '2031-06-30' } }],
])
const slot = (day: string, start = '10:00', end = '11:00') => ({ day, start, end })
const planned = (id: string, day: string, start?: string, end?: string, offeringId = 'o1'): Planned => ({
  id, offeringId, ...slot(day, start, end),
})
/** Another lecture that overlaps the planned one with this ID */
const clash = (id: string, other: Partial<Clash>): Clash => ({
  id, otherId: 'x', offeringId: 'o1', otherOffering: 'o3', subject: 'Hadith', teachers: [], students: [],
  ...slot('2030-10-05'), ...other,
})
const early = { day: '2030-08-01', time: '08:00' }

describe('lectureWarnings', () => {
  it('has nothing to say about lectures without a problem', () => {
    expect(lectureWarnings([planned('a', '2030-10-05')], offerings, [], early)).toEqual([])
    // Another offering at the same time, with other people
    expect(lectureWarnings([planned('a', '2030-10-05')], offerings, [clash('a', {})], early)).toEqual([])
  })

  it('W19: each day outside the semester of its own offering once, and its first and last day are inside', () => {
    const lectures = [
      planned('a', '2030-09-01'), planned('b', '2031-01-15'), planned('c', '2031-01-16'), planned('d', '2030-08-31'),
      planned('e', '2031-01-16', '12:00', '13:00'), planned('f', '2031-02-01', '10:00', '11:00', 'o2'),
      planned('g', '2030-10-05', '10:00', '11:00', 'o2'),
    ]
    expect(lectureWarnings(lectures, offerings, [], early)).toEqual([
      { code: 'W19', params: { days: ['2030-08-31', '2030-10-05', '2031-01-16'] } },
    ])
  })

  it('W20: every start that has come, also in this minute, and none for a restored lecture', () => {
    const lectures = [planned('a', '2030-10-06'), planned('b', '2030-10-05', '12:00', '13:00'), planned('c', '2030-10-04')]
    expect(lectureWarnings(lectures, offerings, [], { day: '2030-10-05', time: '12:00' })).toEqual([
      { code: 'W20', params: { slots: [slot('2030-10-04'), slot('2030-10-05', '12:00', '13:00')] } },
    ])
    expect(lectureWarnings(lectures, offerings, [], null)).toEqual([])
  })

  it('W21 to W23: each text once for a teacher or subject, with the times of the other lectures', () => {
    const lectures = ['a', 'b', 'c'].map((id, i) => planned(id, `2030-10-0${5 + i}`))
    const later = slot('2030-10-06', '10:30', '12:00')
    const clashes = [
      clash('b', { ...later, teachers: ['Omar', 'Ali'], students: ['s2', 's3'] }),
      clash('a', { teachers: ['Ali'], students: ['s1', 's2'] }),
      clash('a', { teachers: ['Ali'], students: ['s1'] }), // Two planned ones can meet the same lecture
      clash('c', { subject: 'Arabic', ...slot('2030-10-07'), students: ['s1'] }),
      clash('c', { otherOffering: 'o1', subject: 'Fiqh', ...slot('2030-10-07', '09:00', '10:30') }),
    ]
    expect(lectureWarnings(lectures, offerings, clashes, early)).toEqual([
      { code: 'W21', params: { slots: [slot('2030-10-07', '09:00', '10:30')] } },
      { code: 'W22', params: { teacher: 'Ali', subject: 'Hadith', slots: [slot('2030-10-05'), later] } },
      { code: 'W22', params: { teacher: 'Omar', subject: 'Hadith', slots: [later] } },
      { code: 'W23', params: { subject: 'Arabic', count: 1, slots: [slot('2030-10-07')] } },
      { code: 'W23', params: { subject: 'Hadith', count: 3, slots: [slot('2030-10-05'), later] } },
    ])
  })
})

describe('findProblems', () => {
  it('gives every planned lecture its own codes', () => {
    const lectures = [planned('a', '2030-08-01'), planned('b', '2030-10-05'), planned('c', '2030-10-06')]
    const clashes = [
      clash('b', { otherOffering: 'o1' }), clash('b', { students: ['s1'] }), clash('a', { teachers: ['Ali'] }),
    ]
    const problems = findProblems(lectures, offerings, clashes, { day: '2030-08-01', time: '10:00' })
    expect([...problems].map(([id, codes]) => [id, [...codes]])).toEqual([
      ['a', ['W19', 'W20', 'W22']], ['b', ['W21', 'W23']], ['c', []],
    ])
  })
})
