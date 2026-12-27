import type { Prisma } from '@/generated/prisma/client'

type Tx = Prisma.TransactionClient

// The queries of the backup and the restore. `npm run backup` runs them as the role that only reads,
// and `npm run restore` as the owner of the tables. The running site uses none of them

// ---- Backup ----

/** What pg_dump needs to read the same state as this transaction, which must be REPEATABLE READ and stay open */
export async function exportSnapshot(tx: Tx): Promise<string> {
  await tx.$executeRaw`SET TRANSACTION READ ONLY`
  const [{ id }] = await tx.$queryRaw<{ id: string }[]>`SELECT pg_export_snapshot() AS id`
  return id
}

export type RowCounts = Record<string, number>

/** The number of rows of every table. The names of the tables come from the database, and format() quotes them */
export async function countRows(tx: Tx): Promise<RowCounts> {
  const rows = await tx.$queryRaw<{ name: string; rows: string }[]>`
    SELECT relname::text AS name,
      substring(query_to_xml(format('SELECT count(*) AS n FROM public.%I', relname), false, true, '')::text FROM '<n>(\\d+)</n>') AS rows
    FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' ORDER BY relname`
  return Object.fromEntries(rows.map(({ name, rows }) => [name, Number(rows)]))
}

/** Which of these notes exist */
export async function findBackupNotes(tx: Tx, names: string[]): Promise<string[]> {
  const notes = await tx.backupNote.findMany({ where: { name: { in: names } }, select: { name: true } })
  return notes.map(({ name }) => name)
}

/** When two backups save the same note, the later one stays. But not a time in the future, from a computer with a wrong clock */
export async function saveBackupNote(tx: Tx, name: string, bytes: number, savedAt: Date): Promise<void> {
  await tx.$executeRaw`
    INSERT INTO backup_notes (name, bytes, saved_at) VALUES (${name}, ${bytes}::bigint, ${savedAt.toISOString()}::timestamptz)
    ON CONFLICT (name) DO UPDATE SET bytes = EXCLUDED.bytes, saved_at = EXCLUDED.saved_at
    WHERE backup_notes.saved_at < EXCLUDED.saved_at OR backup_notes.saved_at > now() + interval '5 minutes'`
}

/** Until the end of the transaction. False: another backup copies the book files now */
export async function lockBookCopies(tx: Tx): Promise<boolean> {
  const [{ locked }] = await tx.$queryRaw<{ locked: boolean }[]>`
    SELECT pg_try_advisory_xact_lock(hashtextextended('backup of the book files', 0)) AS locked`
  return locked
}

const BOOK_FILE = { id: true, sizeBytes: true, pageCount: true, contentHash: true } as const
export type SavedBookFile = Prisma.BookFileGetPayload<{ select: typeof BOOK_FILE }>

/** Every published file, also the older ones of an edition */
export const allBookFiles = (tx: Tx): Promise<SavedBookFile[]> =>
  tx.bookFile.findMany({ select: BOOK_FILE, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })

// ---- Restore ----

/** Tables, views and sequences in `public`, without those of an extension. More than 0: not an empty database */
export async function countRelations(tx: Tx): Promise<number> {
  const [{ count }] = await tx.$queryRaw<{ count: number }[]>`
    SELECT count(*)::int AS count FROM pg_class c
    WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e')`
  return count
}

/** This role could start programs or use files on the computer of PostgreSQL */
export async function mayUseServer(tx: Tx): Promise<boolean> {
  const [{ may }] = await tx.$queryRaw<{ may: boolean }[]>`
    SELECT bool_or(pg_has_role(current_user, oid, 'MEMBER')) AS may FROM pg_roles
    WHERE rolname IN ('pg_execute_server_program', 'pg_read_server_files', 'pg_write_server_files')` // A superuser is a member of all
  return may
}

/** Every login ends. Returns how many there were */
export async function deleteAllSessions(tx: Tx): Promise<number> {
  return (await tx.session.deleteMany()).count
}
