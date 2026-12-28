'use client'

import { useId } from 'react'
import type { OfferingChoiceData } from '@/lib/academics'
import { fillText, messages } from '@/lib/i18n'
import { classText } from './ClassName'

const texts = messages.academics

type Props = {
  /** The offerings of the chosen subject in this semester and academic year */
  existing: OfferingChoiceData[]
  /** Null: a new offering */
  value: string | null
  onChange: (value: string | null) => void
  name: string
}

/** A new offering first, then those that other classes already take, with their classes and teachers (5.6, 5.7) */
export function OfferingChoice({ existing, value, onChange, name }: Props) {
  const note = useId()
  const choices = [null, ...existing]

  return (
    <fieldset aria-describedby={existing.length > 0 ? note : undefined} className="flex flex-col gap-2">
      <legend className="font-bold">{texts.pages.offering}</legend>
      {choices.map((offering) => (
        <label
          key={offering?.id ?? 'new'}
          className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-field-border bg-surface p-3 has-checked:border-primary has-checked:bg-tint"
        >
          <input
            type="radio"
            name={name}
            className="mt-1.5 size-5 shrink-0 accent-primary"
            checked={value === (offering?.id ?? null)}
            onChange={() => onChange(offering?.id ?? null)}
          />
          {offering ? <Existing offering={offering} /> : <span className="font-bold">{texts.new.newOffering}</span>}
        </label>
      ))}
      {existing.length > 0 && <p id={note} className="text-sm">{texts.new.sharedOfferingNote}</p>}
    </fieldset>
  )
}

function Existing({ offering: { classes, teachers } }: { offering: OfferingChoiceData }) {
  const list = (names: string[]) => names.join(messages.ui.listSeparator)
  const teacherNames = teachers.map((t) => (t.active ? t.name : `${t.name} (${texts.inactive})`))

  return (
    <span className="flex min-w-0 flex-col">
      <span className="font-bold">{texts.new.existingOffering}</span>
      <span className="text-sm">
        {classes.length > 0
          ? fillText(texts.pages.offeringClasses, { names: list(classes.map(classText)) })
          : texts.pages.offeringNoClass}
      </span>
      <span className="text-sm">
        {teachers.length > 0
          ? fillText(texts.pages.offeringTeachers, { names: list(teacherNames) })
          : texts.note.noTeacher}
      </span>
    </span>
  )
}
