import { WarningLine } from '@/components/academics/WarningDialog'
import type { Stopped } from '@/lib/grades/automatic'
import { getMessage, messages } from '@/lib/i18n'

const texts = messages.grades

/** 10.3: why a student who passed automatically still waits for a class */
export function StoppedReason({ stopped }: { stopped: Stopped }) {
  if (stopped.reason === 'WARNINGS') {
    return (
      <ul className="flex flex-col gap-1">
        {stopped.warnings.flatMap((group) => group.warnings.map((warning, i) => <WarningLine key={`${group.fingerprint} ${i}`} warning={warning} />))}
      </ul>
    )
  }
  if (stopped.reason === 'ERROR') {
    return (
      <p>
        {texts.automaticFailed}
        {stopped.error && <span className="block">{getMessage(stopped.error)}</span>}
      </p>
    )
  }
  const text = {
    NO_CLASS: messages.academics.waiting.nextClass,
    OWN_PLACEMENT: texts.tookSubjects,
    MISTAKE: texts.placedByMistake,
    BY_HAND: texts.movedByHand,
  }[stopped.reason]
  return <p>{text}</p>
}
