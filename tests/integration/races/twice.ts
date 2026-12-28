import { expect } from 'vitest'
import { db } from '@/lib/db'

// Every operation that changes data is sent once, twice at the same moment, and twice one after the other. Whatever happens, the
// database must have the same new rows and the same audit entries as after one request

type Answer = { success?: boolean; error?: string; reason?: string; warnings?: { fingerprint: string }[]; status?: number; data?: { saved?: unknown } | null }
/** A request that is ready to be sent, with the warnings that admin confirms */
export type Send = (confirmed: string[]) => Promise<unknown>
/** Each call gives a request for data of its own */
export type Row = {
  prepare: () => Promise<Send>
  /** The answer to the same request again. Without it, the answers of both requests are 'saved' */
  again?: string
  /** The same for the second one at the same moment, if it is another one */
  together?: string
  /** A table with one row more for the second request, which the hourly cleanup deletes */
  temporary?: string
}

const text = (answer: unknown): string => {
  const { success, error, reason, warnings, status, data } = (answer ?? {}) as Answer
  if (status !== undefined && status >= 400) return `status ${status}`
  if (success) return data?.saved === false ? 'changed by another person' : 'saved'
  return error ?? reason ?? (warnings ? 'warnings' : JSON.stringify(answer))
}

/** How many rows each table has. Nothing about logins */
async function rows(): Promise<Record<string, number>> {
  const all = await db.$queryRaw<{ name: string; rows: number }[]>`
    SELECT table_name::text AS name,
      (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %I', table_name), false, true, '')))[1]::text::int AS rows
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name !~ 'session|rate_limit|^_' ORDER BY 1`
  return Object.fromEntries(all.map(({ name, rows }) => [name, rows]))
}

/** What `run` adds: rows by their table, and the actions of the audit entries */
export async function added<T>(run: () => Promise<T>) {
  const known = new Set((await db.auditLog.findMany({ select: { id: true } })).map(({ id }) => id))
  const before = await rows()
  const answers = await run()
  const after = await rows()
  const entries = (await db.auditLog.findMany({ select: { id: true, action: true } })).filter(({ id }) => !known.has(id))
  return {
    answers,
    saved: {
      rows: Object.fromEntries(Object.entries(after).filter(([name, n]) => n !== before[name]).map(([name, n]) => [name, n - before[name]])),
      entries: entries.map(({ action }) => action).sort(),
    },
  }
}

/** The request with the warnings that the first try brings, like an admin who confirms them */
async function ready({ prepare }: Row): Promise<() => Promise<unknown>> {
  const send = await prepare()
  const first = await added(async () => ((await send([])) as Answer).warnings?.map(({ fingerprint }) => fingerprint))
  // Without a warning it was saved, so there is another one
  if (!first.answers) return prepare().then((next) => () => next([]))
  expect(first.saved).toEqual({ rows: {}, entries: [] })
  return () => send(first.answers!)
}

export async function sendTwice(row: Row): Promise<void> {
  const one = await ready(row)
  const once = await added(one)
  expect(text(once.answers)).toBe('saved')
  if (row.temporary) once.saved.rows[row.temporary] += 1

  const both = await ready(row)
  const together = await added(() => Promise.all([both(), both()]))
  const answers = together.answers.map(text)
  const second = row.together ?? row.again ?? 'saved'
  expect({ answers: answers.sort(), ...together.saved }).toEqual({ answers: ['saved', second].sort(), ...once.saved })

  const twice = await ready(row)
  const inARow = await added(async () => [await twice(), await twice()])
  expect({ answers: inARow.answers.map(text), ...inARow.saved }).toEqual({ answers: ['saved', row.again ?? 'saved'], ...once.saved })
}
