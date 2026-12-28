// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactElement } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { AddSubjectForm } from '@/components/academics/AddSubjectForm'
import { PersonName } from '@/components/academics/PersonName'
import { StudentPicker } from '@/components/academics/StudentPicker'
import { GiveMakeups } from '@/components/exams/MakeupForm'
import { messages } from '@/lib/i18n'

vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn() }))
vi.mock('@/app/actions/classes', () => ({ addClassSubjectAction: vi.fn() }))
vi.mock('@/app/actions/makeups', () => ({ giveMakeupsAction: vi.fn(), changeMakeupAction: vi.fn(), withdrawMakeupAction: vi.fn() }))

afterEach(cleanup)

// The last 4 digits tell two students with the same name apart. The stars say that it is only a part (security.md)

const twins = [{ id: 'a', name: 'أحمد', active: true, idLast4: '0412' }, { id: 'b', name: 'بلال', active: true }]
const PLACES: [string, ReactElement, string?][] = [
  ['the name of a person', <>{twins.map((x) => <PersonName key={x.id} {...x} />)}</>],
  ['adding students', <StudentPicker key="s" classId="c" search="" page={1} pages={1} selected={[]} onToggle={() => {}}
    students={twins.map((x) => ({ ...x, inClass: false }))} />],
  ['a new subject', <AddSubjectForm key="n" classId="c" subjects={[{ id: 'f', name: 'فقه', stopped: false }]} taken={[]} offerings={[]} initial={{ semester: 'FIRST', subjectId: '' }}
    students={twins.map((x) => ({ ...x, room: [] }))} />],
  ['makeup exams', <GiveMakeups key="m" examId="e" students={twins.map(({ id, name, idLast4 }) => (
    { id, name, idLast4: idLast4 ?? null, className: 'صف', left: false, deactivated: false, waiting: false }
  ))} />, messages.examsNew.action.give],
]

it.each(PLACES)('shows an ID number only as stars and its last 4 digits: %s', (_place, page, opens) => {
  const { container } = render(page)
  if (opens) fireEvent.click(screen.getByRole('button', { name: opens }))
  expect(screen.getByText('****0412').getAttribute('dir')).toBe('ltr')
  expect(container.textContent).toContain('بلال')
  expect(container.textContent!.match(/\*+/g)).toEqual(['****']) // Nothing for the one without the digits
})
