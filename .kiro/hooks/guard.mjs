// Runs before every tool call of Kiro. A non-zero exit code blocks the call and shows the reason.
import { readFileSync } from 'node:fs'

const SECRET_FILE = /(^|\/)\.env(\.(?!example$)[\w.-]+)?$/
const RULES = [
  [/(^|[\s'"=/<>(])\.env(?!\.example\b)(\.[\w-]+)*(?=$|[\s'";|&<>)])/, 'the .env files are private'],
  [/\bgit\s+push\b/, 'only the project owner pushes'],
  [/\bgit\s+(reset\s+--hard|clean|rebase|filter-branch)\b/, 'this can lose work or change the Git history'],
  [/\bmigrate\b.*\breset\b|\bdropdb\s+alakademia_dev\b/, 'this deletes the development database'],
  [/\brm\s+-(?=\w*r)(?=\w*f)\w+\s+(\/|~|\.|\*)\/?(\s|$)/, 'this deletes a whole folder'],
  [/\b(sudo|pkill|killall)\b/, 'this can affect the whole computer'],
]

function reasonToBlock(value, key) {
  if (typeof value === 'string') {
    if (SECRET_FILE.test(value)) return 'the .env files are private'
    if (key === 'command') return RULES.find(([pattern]) => pattern.test(value))?.[1]
    return undefined
  }
  if (value === null || typeof value !== 'object') return undefined
  for (const [childKey, child] of Object.entries(value)) {
    const reason = reasonToBlock(child, Array.isArray(value) ? key : childKey)
    if (reason) return reason
  }
}

let input
try {
  input = JSON.parse(readFileSync(0, 'utf8')).tool_input
} catch {
  console.error('Blocked: the safety hook could not read this call')
  process.exit(2)
}

const reason = reasonToBlock(input)
if (reason) {
  console.error(`Blocked: ${reason}. Ask the project owner first.`)
  process.exit(2)
}
