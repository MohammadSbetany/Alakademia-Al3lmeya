import { expect, it } from 'vitest'
import { z } from 'zod'
import { newId } from '@/components/ui/new-id'

it('makes a different UUID each time, as the server accepts it', () => {
  const ids = Array.from({ length: 1000 }, newId)
  expect(new Set(ids).size).toBe(1000)
  expect(ids.every((id) => z.uuidv4().safeParse(id).success)).toBe(true)
})
