'use client'

import { useState } from 'react'
import { endMembershipAction, markAddedByMistakeAction, undoMembershipAction } from '@/app/actions/class-students'
import { ActionMenu, type MenuAction } from '@/components/ui/ActionMenu'
import { announceSaved } from '@/components/ui/Announcer'
import { Button } from '@/components/ui/Button'
import { ButtonLink } from '@/components/ui/ButtonLink'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import type { MembershipControls } from '@/lib/academics'
import { fillText, messages } from '@/lib/i18n'
import { EndDialog, type Ending } from './EndDialog'
import { useChange } from './use-change'
import { WarningDialog } from './WarningDialog'

const texts = messages.academics

type Asked = 'LEFT' | 'REMOVED' | 'MISTAKE' | 'UNDO'

type Props = {
  membership: MembershipControls
  today: string
  /** One button that opens a list, for a page with many students (18.12). The parent is a flex row that wraps */
  menu?: boolean
}

/** The actions of one membership. Nothing changes before the dialog is confirmed (11.12) */
export function MembershipActions({ membership, today, menu = false }: Props) {
  const { id, studentId, studentName, className, status, movedTo } = membership
  const [asked, setAsked] = useState<Asked | null>(null)
  const [gone, setGone] = useState<string[]>([])
  /** After the undo of a transfer: the other class, which may have to be marked "added by mistake" */
  const [offer, setOffer] = useState<MembershipControls['movedTo']>()
  const [markId, setMarkId] = useState(id)
  const close = () => setAsked(null)
  const done = () => {
    close()
    announceSaved()
  }

  const ending = useChange<Ending, null>(
    ({ kind, reason, endedOn }) => endMembershipAction({ membershipId: id, kind, reason, endedOn }),
    done
  )
  const mistake = useChange<{ membershipId: string }, null>(markAddedByMistakeAction, () => {
    done()
    setOffer(undefined)
  })
  const undo = useChange<{ membershipId: string; undoes: string }, { gone: string[] }>(
    undoMembershipAction,
    (result) => {
      done()
      setGone(result.gone)
      setOffer(movedTo)
    }
  )

  const open = status === 'CURRENT'
  const canUndo = status === 'MISTAKE' || membership.endedOn !== null
  const label = (action: string) => fillText(texts.pages.actionsFor, { action, name: `${studentName} (${className})` })
  const resultAction = membership.hasResult ? texts.pages.changeResult : texts.new.recordResult
  const dialog = asked === 'MISTAKE' ? mistake : undo

  function ask(next: Asked, membershipId = id) {
    for (const change of [ending, mistake, undo]) change.back()
    setMarkId(membershipId)
    setAsked(next)
  }

  const can = {
    leave: open,
    transfer: open && membership.kind === 'MAIN',
    result: membership.canHaveResult,
    undo: canUndo && Boolean(membership.undoes),
    mistake: status !== 'MISTAKE',
  }
  const transferPage = `/admin/students/${studentId}/transfer`
  const resultPage = `/admin/classes/${membership.classId}/results`

  const button = (next: Asked, action: string) => (
    <Button variant="secondary" aria-label={label(action)} onClick={() => ask(next)}>
      {action}
    </Button>
  )
  const inMenu: MenuAction[] = [
    ...(can.transfer ? [{ label: texts.new.transfer, href: transferPage }] : []),
    ...(can.result ? [{ label: resultAction, href: resultPage }] : []),
    ...(can.undo ? [{ label: texts.action.undo, onSelect: () => ask('UNDO') }] : []),
    ...(can.leave
      ? [
          { label: texts.action.left, danger: true, onSelect: () => ask('LEFT') },
          { label: texts.action.removed, danger: true, onSelect: () => ask('REMOVED') },
        ]
      : []),
    ...(can.mistake ? [{ label: texts.action.mistake, danger: true, onSelect: () => ask('MISTAKE') }] : []),
  ]

  return (
    <div className={menu ? 'contents' : 'flex flex-col gap-2'}>
      {menu ? (
        inMenu.length > 0 && (
          <ActionMenu label={label(texts.action.menu)} actions={inMenu}>
            {texts.action.menu}
          </ActionMenu>
        )
      ) : (
        <div className="flex flex-wrap gap-2">
          {can.leave && button('LEFT', texts.action.left)}
          {can.leave && button('REMOVED', texts.action.removed)}
          {can.transfer && (
            <ButtonLink href={transferPage} variant="secondary" label={label(texts.new.transfer)}>
              {texts.new.transfer}
            </ButtonLink>
          )}
          {can.result && (
            <ButtonLink href={resultPage} variant="secondary" label={label(resultAction)}>
              {resultAction}
            </ButtonLink>
          )}
          {can.undo && button('UNDO', texts.action.undo)}
          {can.mistake && button('MISTAKE', texts.action.mistake)}
        </div>
      )}

      <div role="status" className={`flex flex-col gap-2 font-bold text-danger ${menu ? 'basis-full' : 'empty:-mb-2'}`}>
        {gone.map((subject) => (
          <p key={subject}>{fillText(texts.note.subjectGone, { subject })}</p>
        ))}
      </div>
      {offer && (
        <div className="flex basis-full flex-col items-start gap-2 rounded-lg border border-line p-3">
          <p>{fillText(texts.pages.wasMovedTo, { class: offer.className })}</p>
          <Button variant="secondary" onClick={() => ask('MISTAKE', offer.membershipId)}>
            {texts.action.mistake}
          </Button>
        </div>
      )}

      {(asked === 'LEFT' || asked === 'REMOVED') && (
        <EndDialog
          kind={asked}
          name={studentName}
          today={today}
          startedOn={membership.startedOn}
          kept={membership.kept}
          pending={ending.pending}
          error={ending.error}
          onConfirm={ending.submit}
          onClose={close}
        />
      )}
      {/* First the question, and then the warnings, if there are any */}
      <ConfirmDialog
        open={(asked === 'MISTAKE' || asked === 'UNDO') && dialog.groups.length === 0}
        title={asked === 'MISTAKE' ? texts.action.mistake : texts.action.undo}
        description={`${studentName} (${offer && markId === offer.membershipId ? offer.className : className}): ${asked === 'MISTAKE' ? texts.pages.mistakeText : texts.pages.undoText}`}
        confirmLabel={asked === 'MISTAKE' ? texts.action.mistake : texts.pages.undoLast}
        danger={asked === 'MISTAKE'}
        pending={dialog.pending}
        error={dialog.error?.text}
        onConfirm={() =>
          asked === 'MISTAKE'
            ? mistake.submit({ membershipId: markId })
            : undo.submit({ membershipId: id, undoes: membership.undoes! })
        }
        onClose={close}
      />
      <WarningDialog
        groups={dialog.groups}
        pending={dialog.pending}
        onConfirm={dialog.confirm}
        onBack={() => {
          dialog.back()
          close()
        }}
      />
    </div>
  )
}
