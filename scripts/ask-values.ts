import { Writable } from 'node:stream'
import { createInterface } from 'node:readline/promises'

// A pipe that stays open without data must not keep the command waiting
const PIPE_WAIT_MS = 5_000

export type Question = {
  prompt: string
  secret?: boolean
  /** With any other answer nothing more is asked, and the answers end with it */
  stopUnless?: string
}

/**
 * Asks on stderr, one line for each answer. Returns null if the input ends before all are given.
 * On a terminal a secret answer is not shown.
 */
export async function askValues(questions: Question[]): Promise<string[] | null> {
  const terminal = process.stdin.isTTY === true
  // On a terminal readline itself shows what is typed, through this stream
  let hidden = false
  const output = new Writable({
    write(chunk, _encoding, done) {
      if (!hidden) process.stderr.write(chunk)
      done()
    },
  })
  const reader = createInterface({ input: process.stdin, output, terminal, historySize: 0 })
  // Several lines pasted at once arrive before their questions, and one of them can be the secret answer
  reader.on('line', () => { hidden = terminal })
  const lines = reader[Symbol.asyncIterator]()
  const timer = terminal ? undefined : setTimeout(() => reader.close(), PIPE_WAIT_MS)

  try {
    const answers: string[] = []
    for (const { prompt, secret = false, stopUnless } of questions) {
      hidden = false
      reader.setPrompt(prompt)
      output.write(prompt)
      hidden = secret && terminal
      const line = await lines.next()
      if (secret && terminal) process.stderr.write('\n')
      if (line.done) return null
      answers.push(line.value)
      if (stopUnless !== undefined && line.value.trim() !== stopUnless) return answers
    }
    return answers
  } finally {
    clearTimeout(timer)
    reader.close()
    process.stdin.destroy()
  }
}
