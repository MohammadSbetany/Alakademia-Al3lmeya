import { Prisma } from '@/generated/prisma/client'

// Lists in pages, for raw queries. Every row of the query has `total`, the number of all rows

export const PER_PAGE = 20

/** A page number after the last page gives the last page */
export const range = (page: number, total: Prisma.Sql, size = PER_PAGE) => Prisma.sql`LIMIT ${size} OFFSET LEAST(
  ${(page - 1) * size}::bigint, GREATEST((${total}) - 1, 0) / ${size} * ${size})`

export type Page<T> = { items: T[]; total: number; page: number; pages: number }

/** Every row has the number of all rows, so no row means that there is nothing at all */
export function toPage<T extends { total: number }>(rows: T[], page: number, size = PER_PAGE): Page<Omit<T, 'total'>> {
  const total = rows[0]?.total ?? 0
  const pages = Math.max(1, Math.ceil(total / size))
  return { items: rows.map(({ total: _, ...item }) => item), total, page: Math.min(page, pages), pages }
}
