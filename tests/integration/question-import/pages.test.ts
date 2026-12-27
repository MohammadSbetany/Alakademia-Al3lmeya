import { clearCookies } from '../setup/next-mocks'
import { randomUUID } from 'node:crypto'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import UploadPage from '@/app/admin/question-bank/[subjectId]/import/page'
import { db } from '@/lib/db'
import { messages } from '@/lib/i18n'
import { school, type School } from '../exams/world'
import { itIsOnlyForAdmins, logInAs } from '../setup/log-in'

// The forms need the router of a real page
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ push: () => {} }),
}))

const labels = messages.questionImportNew
const notFound = { digest: expect.stringContaining('404') }
const upload = (subjectId: string) => () => UploadPage({ params: Promise.resolve({ subjectId }) })

let s: School
let subjectName: string

beforeAll(async () => {
  s = await school(0)
  subjectName = (await db.subject.findUniqueOrThrow({ where: { id: s.subjectId } })).name
})

beforeEach(async () => {
  clearCookies()
  await logInAs('ADMIN')
})

describe('the upload page', () => {
  itIsOnlyForAdmins(() => upload(s.subjectId)())

  it('shows the format of 5.1, one file field and the subject (6.1)', async () => {
    const html = renderToStaticMarkup(await upload(s.subjectId)())
    for (const line of labels.example.split('\n')) expect(html).toContain(line)
    expect(html.match(/type="file"/g)).toHaveLength(1)
    expect(html).toContain('accept=".docx"')
    expect(html).toContain(subjectName)
  })

  it.each(['x', randomUUID()])('shows "not found" for %s', async (id) => {
    await expect(upload(id)()).rejects.toMatchObject(notFound)
  })
})
