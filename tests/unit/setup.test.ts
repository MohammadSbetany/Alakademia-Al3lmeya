import { describe, expect, it } from 'vitest'
import HomePage from '@/app/page'

describe('test setup', () => {
  it('imports a project file through the @/ alias', () => {
    expect(HomePage).toBeTypeOf('function')
  })
})
