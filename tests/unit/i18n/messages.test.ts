import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { getMessage, messages, type MessageKey } from '@/lib/i18n'

const root = fileURLToPath(new URL('../../..', import.meta.url))
const design = readFileSync(join(root, '.kiro/specs/foundation-auth/design.md'), 'utf8')

// Rows of the "Error messages" table: | Scenario | `key` | text |
const rows = [...design.matchAll(/^\| [^|]+ \| `([a-z]+\.[A-Za-z]+)` \| ([^|]+) \|$/gm)].map(
  ([, key, text]) => [key as MessageKey, text.trim()] as const
)

describe('error messages', () => {
  it('finds the whole table in the design', () => {
    expect(rows).toHaveLength(15)
  })

  it.each(rows)('%s matches the design exactly', (key, text) => {
    expect(getMessage(key)).toBe(text)
  })

  it('has no error key that the design does not list', () => {
    const keys = (['account', 'auth'] as const).flatMap((group) =>
      Object.keys(messages[group]).map((name) => `${group}.${name}`)
    )
    expect(keys.sort()).toEqual(rows.map(([key]) => key).sort())
  })
})

it('writes a date with its time in one form', () => {
  const found: string[] = []
  const walk = (value: unknown, path: string) => {
    if (typeof value === 'string') return void (/\{date\}.*\{time\}/.test(value) && !value.includes(messages.dates.dateTime) && found.push(path))
    for (const [key, part] of Object.entries(value as object)) walk(part, path ? `${path}.${key}` : key)
  }
  walk(messages, '')
  // Here {time} is the start and the end of a lecture
  expect(found).toEqual([
    'warning.W20', 'warning.W21', 'warning.W22', 'warning.W23', 'lectures.new.warningDate', 'lectures.new.warningSubjectDate',
  ])
})

describe('the texts of foundation-auth', () => {
  it('has every quoted text, exactly', () => {
    const requirements = readFileSync(join(root, '.kiro/specs/foundation-auth/requirements.md'), 'utf8')
    const quoted = [...requirements.matchAll(/"([^"\n]+)"/g)].map(([, text]) => text).filter((text) => /\p{Script=Arabic}/u.test(text))
    const collect = (value: unknown): string[] =>
      typeof value === 'string' ? [value] : Object.values(value as object).flatMap(collect)
    const all = collect(messages)
    expect(new Set(quoted).size).toBeGreaterThan(10)
    expect(quoted.filter((text) => !all.includes(text))).toEqual([])
  })
})

const lectureRequirements = readFileSync(join(root, '.kiro/specs/lectures-attendance/requirements.md'), 'utf8')
/** W19 to W26, as the messages write them */
const LECTURE_WARNINGS = Object.fromEntries(
  [...lectureRequirements.matchAll(/^\| (W\d+) \| .+ \| (.+) \|$/gm)].map(([, code, text]) => [
    code, text.replace('[other subject]', '{other}').replace(/\[([\w:]+)\]/g, '{$1}'),
  ])
)

describe('the texts of academic-structure', () => {
  const requirements = readFileSync(join(root, '.kiro/specs/academic-structure/requirements.md'), 'utf8')
  const lines = requirements.split('\n')
  const ARABIC = /\p{Script=Arabic}/u
  /** [study year] in the requirements is {studyYear} in the messages */
  const toMessage = (text: string) => text.replace('[study year]', '{studyYear}').replace(/\[([\w:]+)\]/g, '{$1}')
  const collect = (value: unknown): string[] =>
    typeof value === 'string' ? [value] : Object.values(value as object).flatMap(collect)
  const all = collect(messages)

  it('has every quoted text, exactly', () => {
    const quoted = lines
      .filter((line) => !line.startsWith('|'))
      .flatMap((line) => [...line.matchAll(/"([^"]+)"/g)].map(([, text]) => toMessage(text)))
      .filter((text) => ARABIC.test(text))
    expect(new Set(quoted).size).toBeGreaterThan(60)
    expect(quoted.filter((text) => !all.includes(text))).toEqual([])
  })

  it('has every warning under its code', () => {
    const rows = lines.flatMap((line) => line.match(/^\| (W\d+) \| .+ \| (.+) \|$/)?.slice(1) ?? [])
    const expected: Record<string, string> = {}
    for (let i = 0; i < rows.length; i += 2) expected[rows[i]] = toMessage(rows[i + 1])
    const warnings = Object.entries(messages.warning).filter(([key]) => /^W(\d|1[0-8]|55)$/.test(key))
    expect(Object.keys(expected)).toHaveLength(19)
    expect(Object.fromEntries(warnings)).toEqual(expected)
  })

  /** The Arabic cells in the last column of the table after a criterion */
  const table = (criterion: string) => {
    const start = lines.findIndex((line) => line.startsWith(`${criterion} `))
    const first = lines.findIndex((line, i) => i > start && line.startsWith('|'))
    const end = lines.findIndex((line, i) => i > first && !line.startsWith('|'))
    const cells = lines.slice(first, end).map((line) => line.split('|').at(-2)!.trim())
    return cells.filter((text) => ARABIC.test(text)).sort()
  }

  it('has every reason for waiting, and every label of a class', () => {
    expect(table('15.2')).toHaveLength(4)
    expect(Object.values(messages.academics.waiting).sort()).toEqual(table('15.2'))
    const { MISTAKE, ...labels } = messages.academics.status
    expect(table('17.1')).toHaveLength(4)
    expect(Object.values(labels).sort()).toEqual(table('17.1'))
    expect(all).toContain(MISTAKE)
  })
})

describe('the texts of books-library', () => {
  const spec = (file: string) => readFileSync(join(root, '.kiro/specs/books-library', file), 'utf8')
  const requirements = spec('requirements.md')
  const all: string[] = []
  const collect = (value: object): void =>
    Object.values(value).forEach((text) => (typeof text === 'string' ? all.push(text) : collect(text)))
  collect(messages)
  const toMessage = (text: string) => text.replace(/\[([\w:]+)\]/g, '{$1}')

  it('has every quoted text, exactly', () => {
    const quoted = [...requirements.matchAll(/"([^"\n]+)"/g)]
      .map(([, text]) => toMessage(text))
      // The name of a downloaded file is a pattern, not a text
      .filter((text) => /\p{Script=Arabic}/u.test(text) && !text.endsWith('.pdf'))
    expect(new Set(quoted).size).toBeGreaterThan(40)
    // 7.10 and 11.1 use the first word of the button, which also shows the size (8.4)
    const [button] = messages.books.download.split(' (')
    expect(quoted.filter((text) => text !== button && !all.includes(text))).toEqual([])
  })

  it('has the two explanations of 4.1', () => {
    const { replace, replaceHelp, addEdition, addEditionHelp } = messages.books
    expect(requirements).toContain(`"${replace}" (${replaceHelp})`)
    expect(requirements).toContain(`"${addEdition}" (${addEditionHelp})`)
  })

  it('has every error of the design under its key', () => {
    const errors = [...spec('design.md').matchAll(/^\| `(books\.\w+)` \| ([^|]+) \|/gm)]
    expect(errors).toHaveLength(10)
    for (const [, key, text] of errors) expect(getMessage(key as MessageKey)).toBe(toMessage(text.trim()))
  })
})

describe('the texts of lectures-attendance', () => {
  const lines = lectureRequirements.split('\n')
  const ARABIC = /\p{Script=Arabic}/u
  const collect = (value: unknown): string[] =>
    typeof value === 'string' ? [value] : Object.values(value as object).flatMap(collect)
  // One text can have [count] three times, so its names differ from the messages
  const withoutNames = (text: string) => text.replace(/\[[^\]:]+(:[^\]]+)?\]|\{\w+(:[\w:]+)?\}/g, '{$1$2}')
  /** The Arabic cells in the last column of the table after a criterion */
  const table = (criterion: string) => {
    const first = lines.findIndex((line, i) => line.startsWith('|') && i > lines.findIndex((l) => l.startsWith(`${criterion} `)))
    const end = lines.findIndex((line, i) => i > first && !line.startsWith('|'))
    return lines.slice(first, end).map((line) => line.split('|').at(-2)!.trim()).filter((text) => ARABIC.test(text))
  }

  it('has every quoted text, exactly', () => {
    const all = collect(messages).map(withoutNames)
    const quoted = lines.flatMap((line) => [...line.matchAll(/"([^"]+)"/g)].map(([, text]) => text)).filter((text) => ARABIC.test(text))
    expect(new Set(quoted).size).toBeGreaterThan(40)
    expect(quoted.filter((text) => !all.includes(withoutNames(text)))).toEqual([])
  })

  it('has every warning under its code', () => {
    expect(Object.keys(LECTURE_WARNINGS)).toEqual(['W19', 'W20', 'W21', 'W22', 'W23', 'W24', 'W25', 'W26'])
    expect(messages.warning).toMatchObject(LECTURE_WARNINGS)
  })

  it('has every state of a lecture in the order of the table, and the three statuses', () => {
    expect(table('8.2')).toHaveLength(7)
    expect(Object.values(messages.lectures.state)).toEqual(table('8.2'))
    const glossary = lines.find((line) => line.startsWith('| Status '))!
    for (const status of Object.values(messages.lectures.status)) expect(glossary).toContain(` ${status} (`)
  })
})

describe('the texts of question-bank-exams', () => {
  const lines = readFileSync(join(root, '.kiro/specs/question-bank-exams/requirements.md'), 'utf8').split('\n')
  const ARABIC = /\p{Script=Arabic}/u
  const collect = (value: unknown): string[] =>
    typeof value === 'string' ? [value] : Object.values(value as object).flatMap(collect)
  // One text can have [count] three times, so its names differ from the messages
  const withoutNames = (text: string) => text.replace(/\[[^\]:]+(:[^\]]+)?\]|\{\w+(:[\w:]+)?\}/g, '{$1$2}')
  const all = collect(messages).map(withoutNames)
  const missing = (texts: string[]) => texts.filter((text) => !all.includes(withoutNames(text)))
  /** The Arabic cells in the last column of the table after a criterion */
  const table = (criterion: string) => {
    const start = lines.findIndex((line) => line.startsWith(`${criterion} `))
    const first = lines.findIndex((line, i) => i > start && line.startsWith('|'))
    const end = lines.findIndex((line, i) => i > first && !line.startsWith('|'))
    const cells = lines.slice(first, end).map((line) => line.split('|').at(-2)!.trim())
    return cells.flatMap((text) => text.split(', or ')).filter((text) => ARABIC.test(text))
  }

  // What a person writes, not the site: a question number, and a box
  const EXAMPLES = ['س٣:', 'قرأت الشروط وأوافق عليها']

  it('has every quoted text, exactly', () => {
    const quoted = lines.flatMap((line) => [...line.matchAll(/"([^"]+)"/g)].map(([, text]) => text))
      .filter((text) => ARABIC.test(text) && !EXAMPLES.includes(text))
    expect(new Set(quoted).size).toBeGreaterThan(80)
    expect(missing(quoted)).toEqual([])
  })

  it.each([['3.3', 5], ['5.11', 15], ['5.12', 4], ['6.2', 4], ['9.3', 4], ['9.9', 6]])(
    'has every text of the table of %s',
    (criterion, count) => {
      expect(table(criterion)).toHaveLength(count)
      expect(missing(table(criterion))).toEqual([])
    }
  )

  it('has the states in the order of the table', () => {
    const { CANCELLED, DRAFT, RELEASED, PUBLISHED, RUNNING, ENDED } = messages.exams.state
    expect([CANCELLED, DRAFT, RELEASED, PUBLISHED, RUNNING, ENDED]).toEqual(table('9.9'))
  })

  it('has every warning under its code, and a date only in W27 and W32', () => {
    const rows = lines.flatMap((line) => line.match(/^\| (W\d+) \| .+ \| (.+) \|$/)?.slice(1) ?? [])
    const expected: Record<string, string> = {}
    for (let i = 0; i < rows.length; i += 2) expected[rows[i]] = rows[i + 1].replace('[date]', '{date}')
    expect(Object.keys(expected)).toHaveLength(10)
    const warnings = Object.entries(messages.warning)
      .filter(([key]) => /^W\d+$/.test(key) && Number(key.slice(1)) >= 27 && Number(key.slice(1)) <= 36)
    expect(Object.fromEntries(warnings)).toEqual(expected)
    expect(warnings.filter(([, text]) => text.includes('{')).map(([code]) => code)).toEqual(['W27', 'W32'])
  })
})

it('every audit action of question-bank-exams is known (15.1, 16.9)', () => {
  const text = readFileSync(join(root, '.kiro/specs/question-bank-exams/requirements.md'), 'utf8')
  const actions = [...text.matchAll(/`((?:questions?|exam|makeup)_[a-z_]+)`/g)].map(([, action]) => action)
  expect(new Set(actions).size).toBe(20)
  const audit = readFileSync(join(root, 'src/lib/audit/index.ts'), 'utf8')
  expect(actions.filter((action) => !audit.includes(`| '${action}'`))).toEqual([])
})

describe('the texts of practice-exams', () => {
  const text = readFileSync(join(root, '.kiro/specs/practice-exams/requirements.md'), 'utf8')
  const collect = (value: unknown): string[] =>
    typeof value === 'string' ? [value] : Object.values(value as object).flatMap(collect)
  const withoutNames = (part: string) => part.replace(/\[[^\]:]+(:[^\]]+)?\]|\{\w+(:[\w:]+)?\}/g, '{$1$2}')

  it('has every quoted text, exactly', () => {
    const all = collect(messages).map(withoutNames)
    const quoted = [...text.matchAll(/"([^"\n]+)"/g)].map(([, part]) => part).filter((part) => /\p{Script=Arabic}/u.test(part))
    expect(new Set(quoted).size).toBeGreaterThan(40)
    expect(quoted.filter((part) => !all.includes(withoutNames(part)))).toEqual([])
  })

  it('has every audit action of 8.1', () => {
    const actions = [...text.matchAll(/^\|[^|]+\| `(\w+)` \|$/gm)].map(([, action]) => action)
    expect(actions).toHaveLength(3)
    const audit = readFileSync(join(root, 'src/lib/audit/index.ts'), 'utf8')
    expect(actions.filter((action) => !audit.includes(`| '${action}'`))).toEqual([])
  })
})

describe('the texts of exam-taking', () => {
  const text = readFileSync(join(root, '.kiro/specs/exam-taking/requirements.md'), 'utf8')
  const requirements = text.slice(0, text.indexOf('## Decisions'))
  const collect = (value: unknown): string[] =>
    typeof value === 'string' ? [value] : Object.values(value as object).flatMap(collect)
  const withoutNames = (value: string) => value.replace(/\[[^\]:]+(:[^\]]+)?\]|\{\w+(:[\w:]+)?\}/g, '{$1$2}')
  const all = collect(messages).map(withoutNames)
  /** The Arabic cells in the last column of the table after a criterion */
  const table = (criterion: string) => {
    const lines = requirements.split('\n')
    const start = lines.findIndex((line) => line.startsWith(`${criterion} `))
    const first = lines.findIndex((line, i) => i > start && line.startsWith('|'))
    const end = lines.findIndex((line, i) => i > first && !line.startsWith('|'))
    const cells = lines.slice(first, end).map((line) => line.split('|').at(-2)!.trim())
    return cells.filter((cell) => /\p{Script=Arabic}/u.test(cell))
  }

  it('has every quoted text, exactly', () => {
    const quoted = [...requirements.matchAll(/"([^"\n]+)"/g)].map(([, quote]) => quote)
      .filter((quote) => /\p{Script=Arabic}/u.test(quote))
    expect(new Set(quoted).size).toBeGreaterThan(60)
    expect(quoted.filter((quote) => !all.includes(withoutNames(quote)))).toEqual([])
  })

  it('has every text of the tables of 1.4, 2.5 and 12.1', () => {
    const { state, notStarted, over, alreadySent, attemptOver } = messages.examTaking
    expect(Object.values(state)).toEqual(table('1.4'))
    expect([notStarted, over, alreadySent, attemptOver].map(withoutNames)).toEqual(table('2.5').map(withoutNames))
    expect(Object.values(messages.examAttempts.state)).toEqual(table('12.1'))
  })

  it('knows the two audit actions of 16.1', () => {
    const actions = [...new Set([...requirements.matchAll(/`(exam_attempt_\w+)`/g)].map(([, action]) => action))]
    expect(actions).toHaveLength(2)
    const audit = readFileSync(join(root, 'src/lib/audit/index.ts'), 'utf8')
    expect(actions.filter((action) => !audit.includes(`| '${action}'`))).toEqual([])
  })
})

describe('the texts of grades', () => {
  const text = readFileSync(join(root, '.kiro/specs/grades/requirements.md'), 'utf8')
  const requirements = text.slice(0, text.indexOf('## Decisions'))
  const collect = (value: unknown): string[] =>
    typeof value === 'string' ? [value] : Object.values(value as object).flatMap(collect)
  const withoutNames = (value: string) => value.replace(/\[[^\]:]+(:[^\]]+)?\]|\{\w+(:[\w:]+)?\}/g, '{$1$2}')
  const all = collect(messages).map(withoutNames)
  // An example of {grade} من {max} (4.1), and the decimal sign that a person types (4.3)
  const EXAMPLES = ['17 من 20', '\u066B']

  it('has every quoted text, exactly', () => {
    const quoted = requirements.split('\n').filter((line) => !/^\| W\d/.test(line))
      .flatMap((line) => [...line.matchAll(/"([^"]+)"/g)].map(([, quote]) => quote))
      .filter((quote) => /\p{Script=Arabic}/u.test(quote) && !EXAMPLES.includes(quote))
    expect(new Set(quoted).size).toBeGreaterThan(45)
    expect(quoted.filter((quote) => !all.includes(withoutNames(quote)))).toEqual([])
  })

  it('has every warning under its code', () => {
    const rows = [...requirements.matchAll(/^\| (W\d+) \| .+ \| (.+) \|$/gm)]
    expect(rows.map(([, code]) => code)).toEqual(['W46', 'W47', 'W48', 'W49', 'W50', 'W51', 'W52', 'W53', 'W54', 'W56'])
    expect(messages.warning).toMatchObject(
      Object.fromEntries(rows.map(([, code, value]) => [code, value.replace(/\[([\w:]+)\]/g, '{$1}')]))
    )
  })

  it('knows the 16 audit actions of 15.1, and no other one', () => {
    const table = requirements.slice(requirements.indexOf('15.1 WHEN'), requirements.indexOf('15.2 THE'))
    const actions = [...table.matchAll(/`(\w+)`/g)].map(([, action]) => action)
    expect(actions).toHaveLength(16)
    const audit = readFileSync(join(root, 'src/lib/audit/index.ts'), 'utf8')
    const group = audit.slice(audit.indexOf('  // Grades\n'), audit.indexOf('  // Commands of the operator'))
    expect([...group.matchAll(/\| '(\w+)'/g)].map(([, action]) => action)).toEqual(actions)
  })
})

describe('the texts of results-publishing', () => {
  const text = readFileSync(join(root, '.kiro/specs/results-publishing/requirements.md'), 'utf8')
  const requirements = text.slice(0, text.indexOf('## Decisions'))
  const ARABIC = /\p{Script=Arabic}/u
  const collect = (value: unknown): string[] =>
    typeof value === 'string' ? [value] : Object.values(value as object).flatMap(collect)
  const toMessage = (part: string) => part.replace(/\[([\w:]+)\]/g, '{$1}')
  const { pdf, message } = messages.readyResults

  it('has every quoted text, exactly', () => {
    const all = collect(messages)
    const quoted = [...requirements.matchAll(/"([^"\n]+)"/g)].map(([, part]) => toMessage(part))
      // The name of a file is a pattern, not a text
      .filter((part) => ARABIC.test(part) && !part.endsWith('.pdf'))
    expect(new Set(quoted).size).toBe(28)
    // 4.2: the PDF adds the letter and the option
    const answer = `${pdf.correct}: {letter}) {option}`
    expect(quoted).toContain(answer)
    expect(quoted.filter((part) => part !== answer && !all.includes(part))).toEqual([])
  })

  it('has the words of the message of 3.1', () => {
    const block = /```text\n([^]*?)```/.exec(requirements)![1].split('\n').filter(Boolean)
    expect(block).toEqual([
      message.greeting, `${message.className}: [class]`, `${message.subject}: [subject]`,
      `${message.exam}: ${messages.exams.type.MIDTERM}`, `${message.names}:`, '1. [name]', '2. [name]', message.closing,
    ])
  })
})

describe('Arabic text', () => {
  const arabic = /\p{Script_Extensions=Arabic}/u
  const src = join(root, 'src')
  const files = readdirSync(src, { recursive: true, encoding: 'utf8' })
    .map((file) => join(src, file))
    // An image or a font is not text: its bytes can look like Arabic letters
    .filter((file) => statSync(file).isFile() && !/\.(png|ttf)$/.test(file))
  const withArabic = files
    .filter((file) => arabic.test(readFileSync(file, 'utf8')))
    .map((file) => relative(root, file))

  it('is only in the messages file', () => {
    expect(files.length).toBeGreaterThan(5)
    // The first one has the letters that a search treats as the same. The last one has letters and words that it looks for
    // in a Word file. Both show nothing
    expect(withArabic.sort()).toEqual([
      'src/lib/arabic/search.ts', 'src/lib/i18n/messages/ar.ts', 'src/lib/question-import/parse-questions.ts',
    ])
  })
})

it('has every quoted Arabic text of security-operations, exactly', () => {
  const text = readFileSync(join(root, '.kiro/specs/security-operations/requirements.md'), 'utf8')
  const quoted = [...text.matchAll(/"([^"\n]+)"/g)].map(([, quote]) => quote).filter((quote) => /\p{Script=Arabic}/u.test(quote))
  const collect = (value: unknown): string[] =>
    typeof value === 'string' ? [value] : Object.values(value as object).flatMap(collect)
  const all = collect(messages)
  expect(new Set(quoted).size).toBe(4)
  expect(quoted.filter((quote) => !all.includes(quote))).toEqual([])
})
