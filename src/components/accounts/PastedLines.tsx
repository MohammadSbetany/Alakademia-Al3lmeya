import { useId } from 'react'
import { Button } from '@/components/ui/Button'
import type { PastedLine } from '@/lib/accounts/paste'
import { fillText, getMessage, messages, warningText } from '@/lib/i18n'
import { normalizePhoneNumber } from '@/lib/security/normalize'

const texts = messages.accounts.many

type Props = {
  title: string
  lines: PastedLine[]
  /** Lines whose ID number has an account */
  taken?: number[]
  /** For the lines that admin may have to change */
  onFix?: (line: number, raw: string) => void
}

/** Cards and not a table, which does not fit on a phone. The numbers are only shown to the admin who pasted them */
export function PastedLines({ title, lines, taken = [], onFix }: Props) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h3 id={id} className="text-lg font-bold">{title}</h3>
      <ul className="flex flex-col gap-3">
        {lines.map((line) => (
          <li key={line.line} className="flex min-w-0 flex-col items-start gap-2 rounded-xl border border-line bg-surface p-4">
            <Line line={line} reasons={reasonsOf(line, taken.includes(line.line))} onFix={onFix} />
          </li>
        ))}
      </ul>
    </section>
  )
}

function Line({ line: { line, raw, values, warnings, zeroLost, samePhoneNumber }, reasons, onFix }: { line: PastedLine; reasons: string[]; onFix: Props['onFix'] }) {
  const id = useId()
  const notes = [...zeroLost.map((field) => texts.zeroLost[field]), ...warnings.map(warningText)]
  const { phoneNumber, idNumber } = messages.fields
  return (
    <>
      <h4 className="font-bold">
        <span className="font-normal text-muted">{fillText(texts.line, { line })}</span>
        {values?.fullName && <bdi className="block text-lg wrap-anywhere">{values.fullName}</bdi>}
      </h4>
      {values ? (
        <dl className="flex flex-wrap gap-x-8 gap-y-1">
          <Detail name={phoneNumber} value={values.phoneNumber} />
          <Detail name={idNumber} value={values.idNumber} />
        </dl>
      ) : (
        <p className="line-clamp-4 wrap-anywhere">{raw}</p>
      )}
      {samePhoneNumber.length > 0 && <p className="text-muted">{fillText(texts.samePhoneNumber, { lines: listOf(samePhoneNumber) })}</p>}
      {warnings.some(({ code }) => code === 'W57') && (
        <p>
          {messages.accounts.savedPhone} <bdi dir="ltr" className="font-bold">{normalizePhoneNumber(values!.phoneNumber)}</bdi>
        </p>
      )}
      {reasons.length + notes.length > 0 && (
        <ul id={id} className="flex flex-col gap-1">
          {reasons.map((reason) => (
            <li key={reason} className="font-bold text-danger">
              <span aria-hidden="true">✕ </span>
              {reason}
            </li>
          ))}
          {notes.map((note) => (
            <li key={note} className="font-bold">
              <span aria-hidden="true">! </span>
              {note}
            </li>
          ))}
        </ul>
      )}
      {onFix && (
        <Button variant="secondary" aria-describedby={id} onClick={() => onFix(line, raw)}>
          {fillText(texts.fix, { line })}
        </Button>
      )}
    </>
  )
}

function Detail({ name, value }: { name: string; value: string }) {
  return (
    <div className="flex min-w-0 gap-2">
      <dt className="shrink-0 text-muted">{name}:</dt>
      <dd className="min-w-0 wrap-anywhere">
        <bdi dir="ltr">{value}</bdi>
      </dd>
    </div>
  )
}

function reasonsOf({ values, mistakes, sameIdNumber }: PastedLine, isTaken: boolean): string[] {
  return [
    ...(values ? [] : [texts.columns]),
    ...Object.values(mistakes).map(getMessage),
    ...(sameIdNumber.length > 0 ? [fillText(texts.sameIdNumber, { lines: listOf(sameIdNumber) })] : []),
    ...(isTaken ? [messages.account.idNumberTaken] : []),
  ]
}

const SHOWN = 5
export const listOf = (lines: number[], shown = SHOWN) =>
  lines.slice(0, shown).join(messages.ui.listSeparator) + (lines.length > shown ? ' …' : '')
