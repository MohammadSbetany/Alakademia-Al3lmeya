import { clearCookies, redirectOf } from '../setup/next-mocks'
import { cpSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, expect, it, vi } from 'vitest'
import { loginUser } from '@/app/actions/auth'
import { GET } from '@/app/api/books/files/[fileId]/pages/[page]/route'
import { checkUpload } from '@/lib/books'
import { db } from '@/lib/db'
import { testPdf } from '../../../scripts/test-pdf'
import { subject, year } from '../academics/world'
import { uploadFile } from '../books/upload'
import { newBook, replaceFile } from '../books/world'
import { execute, ROLES } from '../setup/cluster'
import { comeFrom, createUser, formData, newPerson } from '../setup/people'
import { runScript } from '../setup/run-script'
import { backupEnv, cluster, expectNoSecret, filesIn, keyFile, newDatabase, newFolder, query, SITE } from './backup-world'

afterAll(async () => {
  vi.unstubAllEnvs()
  await db.$disconnect()
})

// The rehearsal of 6.14, with the commands of the guide in their order
it('comes back after the database and the books are lost: a login works and a book opens', async () => {
  vi.stubEnv('TRUSTED_IP_HEADER', 'x-real-ip')
  const person = newPerson()
  await createUser(person, { role: 'ADMIN' })
  const logIn = () => {
    clearCookies()
    comeFrom(person.ipAddress)
    return redirectOf(() => loginUser(null, formData({ phoneNumber: person.phoneNumber, idNumber: person.idNumber })))
  }
  const openPage = async (fileId: string) => {
    const answer = await GET(new Request('https://academy.example/api'), { params: Promise.resolve({ fileId, page: '2' }) })
    return [answer.status, Buffer.from(await answer.arrayBuffer()).subarray(0, 5).toString()]
  }
  const id = await uploadFile(await subject('سيرة'), testPdf({ pages: 3 }))
  await checkUpload(id)
  const { sizeBytes, contentHash } = await db.bookUpload.findUniqueOrThrow({ where: { id } })
  const book = await newBook(await year(2030))
  await replaceFile(book.id, { id, sizeBytes, contentHash: contentHash! })
  // The first file of newBook() has no bytes. It is history, and this test is not about it
  await execute(cluster.url('boss', SITE), `ALTER TABLE book_files DISABLE TRIGGER ALL; DELETE FROM book_files WHERE id = '${book.fileId}'; ALTER TABLE book_files ENABLE TRIGGER ALL`)
  expect(await logIn()).toBe('/admin/dashboard')
  expect(await openPage(id)).toEqual([200, '%PDF-'])

  const backups = newFolder()
  const saved = await runScript('backup', { env: backupEnv(backups) })
  expect(saved).toMatchObject({ status: 0, stderr: '' })

  // Lost. The operator downloads the files to another computer
  await db.$disconnect()
  await execute(cluster.url('boss', 'postgres'), `DROP DATABASE ${SITE} WITH (FORCE)`)
  rmSync(join(process.env.STORAGE_LOCAL_DIR!, 'books'), { recursive: true })
  const downloads = newFolder()
  cpSync(backups, downloads, { recursive: true })
  await newDatabase(SITE)

  const key = keyFile()
  const addresses = {
    OWNER_DATABASE_URL: cluster.url('owner', SITE), DATABASE_URL: cluster.url('app', SITE), BACKUP_DATABASE_URL: cluster.url('backup', SITE),
  }
  const file = filesIn(downloads).find((name) => /^hourly\/.*\.age$/.test(name))!
  const restored = await runScript('restore', { env: addresses, args: [join(downloads, file), key], input: `${SITE}\n` })
  expect(restored.status, restored.stderr).toBe(0)
  const deployed = await runScript('db:deploy', { env: addresses })
  expect(deployed.status, deployed.stderr).toBe(0)
  const storage = { DATABASE_URL: addresses.DATABASE_URL, STORAGE_DRIVER: 'local', STORAGE_LOCAL_DIR: process.env.STORAGE_LOCAL_DIR }
  const books = await runScript('restore:books', { env: storage, args: [join(downloads, 'books'), key] })
  expect(books).toMatchObject({ status: 0, stderr: '' })
  expect(books.stdout).toMatch(/1 restored, 0 were complete, 0 failed\n$/)
  expect((await runScript('restore:books', { env: storage, args: [downloads] })).stderr).toContain('Use: npm run restore:books')
  for (const { stdout } of [saved, restored, deployed, books]) expectNoSecret(stdout)

  expect(await query('app', `SELECT current_setting('TimeZone') AS zone, current_user::text AS role`)).toEqual([{ zone: 'UTC', role: ROLES.app }])
  expect(await redirectOf(() => openPage(id))).toBe('/login?expired=1') // The old session is gone
  expect(await logIn()).toBe('/admin/dashboard')
  expect(await openPage(id)).toEqual([200, '%PDF-'])
  // And the next backup knows which books are already saved
  const next = await runScript('backup', { env: backupEnv(newFolder()) })
  expect(next.status, next.stderr).toBe(0)
})
