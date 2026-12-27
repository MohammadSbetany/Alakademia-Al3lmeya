import { logUnexpectedError } from '@/lib/security'

/** Work for after the commit, in this order. It starts its own transactions */
export type AfterCommit = (() => Promise<void>)[]

/** The change is saved already, so an error in here changes neither the change nor its answer */
export async function runAfterCommit(work: AfterCommit): Promise<void> {
  for (const run of work) {
    try {
      await run()
    } catch (error) {
      logUnexpectedError('Work after a saved change failed:', error)
    }
  }
}
