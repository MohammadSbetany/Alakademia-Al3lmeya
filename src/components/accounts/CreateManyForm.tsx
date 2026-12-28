'use client'

import { useEffect, useId, useLayoutEffect, useRef, useState, useTransition } from 'react'
import { createManyAccounts } from '@/app/actions/account-management'
import { Button } from '@/components/ui/Button'
import { ButtonLink } from '@/components/ui/ButtonLink'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Select } from '@/components/ui/Select'
import { Textarea } from '@/components/ui/Textarea'
import type { WarningGroup } from '@/lib/academics'
import { isNewAccountRole } from '@/lib/accounts/form-rules'
import { isRight, readPastedAccounts, type PastedAccounts, type PastedLine } from '@/lib/accounts/paste'
import { fillText, getMessage, messages, type MessageKey } from '@/lib/i18n'
import { ROLE_OPTIONS } from './CreateAccountForm'
import { NumberWarnings } from './NumberWarnings'
import { listOf, PastedLines } from './PastedLines'
import { send } from './send'

const texts = messages.accounts.many

type Preview = PastedAccounts & {
  text: string
  role: string
  /** Lines whose ID number has an account. Only the server knows it, after a creation */
  taken: number[]
}

/**
 * The text stays in the browser until admin confirms, and the preview is made here (22.6). There is no <form>, and the fields
 * have no names: a form that is sent before the page has loaded its code would put the ID numbers into the address.
 */
export function CreateManyForm() {
  const [text, setText] = useState('')
  const [role, setRole] = useState('')
  const [preview, setPreview] = useState<Preview | null>(null)
  const [mistakes, setMistakes] = useState<{ text?: MessageKey; role?: MessageKey }>({})
  const [error, setError] = useState<string>()
  /** How many accounts the last creation made */
  const [done, setDone] = useState<number | null>(null)
  /** An earlier try had no answer, so its accounts may exist */
  const [lost, setLost] = useState(false)
  /** What admin must confirm before the creation. Only the server makes them */
  const [warnings, setWarnings] = useState<WarningGroup[]>([])
  const [pending, startTransition] = useTransition()

  const hintId = useId()
  const area = useRef<HTMLTextAreaElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const result = useRef<HTMLDivElement>(null)
  const message = useRef<HTMLDivElement>(null)

  // What is new gets the focus, so a screen reader reads it
  useEffect(() => {
    box.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [mistakes])
  // In the same moment as the change: otherwise the focus is first at the place of the dialog or button that is gone
  useLayoutEffect(() => {
    if (done === null) result.current?.focus()
    else message.current?.focus()
  }, [preview, done])

  function check() {
    const read = readPastedAccounts(text, role)
    const found = { ...(read.mistake && { text: read.mistake }), ...(!isNewAccountRole(role) && { role: 'account.roleInvalid' as const }) }
    setMistakes(found)
    setError(undefined)
    setDone(null)
    setPreview(Object.keys(found).length > 0 ? null : { ...read, text, role, taken: [] })
  }

  function create({ text, role, lines }: Preview, confirmed: WarningGroup[] = []) {
    setError(undefined)
    startTransition(async () => {
      const form = new FormData()
      form.set('text', text)
      form.set('role', role)
      for (const { fingerprint } of confirmed) form.append('confirmed', fingerprint)
      const answer = await send(() => createManyAccounts(form))
      startTransition(() => {
        // The dialog stays open until now, and is there again only when the warnings have changed
        setWarnings('warnings' in answer ? answer.warnings : [])
        if ('warnings' in answer) return
        if (!answer.success) {
          // Also "busy" can come from a server in front of the site, after the site has done the work
          const unsure = answer.error === 'connection.maybeSaved' || answer.error === 'auth.busy'
          if (unsure) setLost(true)
          setError(unsure ? texts.noAnswer : getMessage(answer.error))
          return
        }
        const { created, taken } = answer.data
        const rest = lines.filter(({ line }) => !created.includes(line))
        const restText = rest.map(({ raw }) => raw).join('\n')
        setText(restText)
        setDone(created.length)
        setPreview(
          rest.length === 0 ? null : {
            ...readPastedAccounts(restText, role),
            text: restText,
            role,
            taken: rest.flatMap(({ line }, index) => (taken.includes(line) ? [index + 1] : [])),
          }
        )
      })
    })
  }

  /** Marks the line in the field, so admin does not have to look for it */
  function goTo(line: number, raw: string) {
    const all = text.split('\n')
    // After other corrections the line can be at another place
    const index = all[line - 1] === raw || !all.includes(raw) ? Math.min(line, all.length) - 1 : all.indexOf(raw)
    const start = all.slice(0, index).reduce((sum, { length }) => sum + length + 1, 0)
    const field = area.current!
    field.focus()
    field.setSelectionRange(start, start + all[index].length)
    // Browsers do not scroll the field to what is marked
    field.scrollTop = (field.scrollHeight * index) / all.length - field.clientHeight / 2
  }

  if (done !== null && !preview) {
    return (
      <div className="flex flex-col gap-5">
        <div ref={message} tabIndex={-1} className="flex flex-col gap-2 rounded-xl border border-primary bg-tint p-5">
          <h2 className="text-lg font-bold">{fillText(texts.done, { count: done })}</h2>
          <p>{texts.canLogIn}</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Button
            onClick={() => {
              setDone(null)
              setLost(false)
            }}
          >
            {texts.another}
          </Button>
          <ButtonLink href="/admin/accounts" variant="secondary">
            {messages.accounts.toList}
          </ButtonLink>
        </div>
      </div>
    )
  }

  const changed = preview !== null && (preview.text !== text || preview.role !== role)
  const isWrong = (line: PastedLine) => !isRight(line) || preview!.taken.includes(line.line)
  const wrong = preview?.lines.filter(isWrong) ?? []
  const good = preview?.lines.filter((line) => !isWrong(line)) ?? []
  const review = good.filter(({ warnings }) => warnings.length > 0)
  const right = good.filter(({ warnings }) => warnings.length === 0)
  const zeroLost = numbersOf(preview?.lines.filter((line) => line.zeroLost.length > 0))

  return (
    <div ref={box} className="flex flex-col gap-5">
      {done !== null && (
        <div ref={message} tabIndex={-1} className="flex flex-col gap-2 rounded-xl border border-primary bg-tint p-5">
          <h2 className="text-lg font-bold">{done === 0 ? texts.none : fillText(texts.done, { count: done })}</h2>
          <p>{texts.rest}</p>
          {lost && preview!.taken.length > 0 && <p>{texts.restAfterLost}</p>}
        </div>
      )}

      <div id={hintId} className="flex flex-col gap-2">
        <p>{texts.order}</p>
        <p className="text-muted">{texts.zeros}</p>
      </div>
      <Textarea
        ref={area}
        label={texts.lines}
        required
        value={text}
        onChange={(event) => setText(event.target.value)}
        readOnly={pending}
        error={mistakes.text && getMessage(mistakes.text)}
        aria-describedby={hintId}
        // Some browsers send a text away to check its spelling, or bring it back later. This one has ID numbers
        spellCheck={false}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        className="max-h-[50vh] min-h-40 overflow-y-auto"
      />
      <Select
        label={messages.accounts.role}
        required
        options={ROLE_OPTIONS}
        value={role}
        onChange={(event) => setRole(event.target.value)}
        disabled={pending}
        error={mistakes.role && getMessage(mistakes.role)}
      />
      <div>
        <Button variant={preview && !changed ? 'secondary' : 'primary'} disabled={pending} onClick={check}>
          {texts.check}
        </Button>
      </div>

      {preview && (
        <section aria-labelledby={`${hintId}-result`} className="flex flex-col gap-5">
          <div
            ref={result}
            tabIndex={-1}
            className="flex flex-col items-start gap-3 rounded-xl border border-line bg-surface p-4"
          >
            <h2 id={`${hintId}-result`} className="text-lg font-bold">{texts.preview}</h2>
            {changed ? (
              <p>{texts.changed}</p>
            ) : (
              <>
                <p className="font-bold">{fillText(texts.right, { count: right.length })}</p>
                {review.length > 0 && <p className="font-bold">{fillText(texts.review, { count: review.length })}</p>}
                <p className="font-bold">{fillText(texts.wrong, { count: wrong.length })}</p>
                <p>{messages.accounts.role}: {messages.roles[preview.role as keyof typeof messages.roles]}</p>
                {preview.header !== null && <p>{fillText(texts.header, { line: preview.header })}</p>}
                {zeroLost.length > 0 && <p className="font-bold">{fillText(texts.zeroLines, { lines: listOf(zeroLost) })}</p>}
                {good.length > 0 && (
                  <>
                    {wrong.length > 0 && <p>{texts.wrongStay}</p>}
                    <p className="text-muted">{texts.takenLater}</p>
                    <Button pending={pending} onClick={() => create(preview)}>
                      {fillText(texts.submit, { count: good.length })}
                    </Button>
                  </>
                )}
              </>
            )}
            <ErrorMessage>{error}</ErrorMessage>
          </div>
          {wrong.length > 0 && <PastedLines title={texts.wrongLines} lines={wrong} taken={preview.taken} onFix={goTo} />}
          {review.length > 0 && <PastedLines title={texts.reviewLines} lines={review} onFix={goTo} />}
          {right.length > 0 && !changed && <PastedLines title={texts.rightLines} lines={right} />}
        </section>
      )}
      {preview && (
        <NumberWarnings
          warning={{ groups: warnings, pending, onConfirm: () => create(preview, warnings), onBack: () => setWarnings([]) }}
        >
          <LinesOfWarnings lines={preview.lines.filter(isRight)} />
        </NumberWarnings>
      )}
    </div>
  )
}

const numbersOf = (lines: PastedLine[] = []) => lines.map(({ line }) => line)

/** One dialog for all lines, so it names them. The cards below it show the numbers themselves */
function LinesOfWarnings({ lines }: { lines: PastedLine[] }) {
  const withCode = (wanted: 'W57' | 'W58') => numbersOf(lines.filter(({ warnings }) => warnings.some(({ code }) => code === wanted)))
  const found = [
    { text: texts.zeroLines, lines: numbersOf(lines.filter(({ zeroLost }) => zeroLost.length > 0)) },
    { text: texts.otherPhoneLines, lines: withCode('W57') },
    { text: texts.otherIdLines, lines: withCode('W58') },
  ]
  return (
    <ul className="flex flex-col gap-2">
      {found.filter(({ lines }) => lines.length > 0).map(({ text, lines }) => (
        <li key={text} className="font-bold wrap-anywhere">{fillText(text, { lines: listOf(lines, Infinity) })}</li>
      ))}
    </ul>
  )
}
