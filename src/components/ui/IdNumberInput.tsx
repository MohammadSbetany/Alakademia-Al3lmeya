'use client'

import { useRef, useState, type ComponentProps } from 'react'
import { flushSync } from 'react-dom'
import { messages } from '@/lib/i18n'
import { Input } from './Input'

/** An ID number has only digits, so a phone shows the number keyboard. The button is for a passport with letters */
export function IdNumberInput(props: Omit<ComponentProps<typeof Input>, 'kind' | 'ref' | 'inputMode'>) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [letters, setLetters] = useState(false)

  function changeKeyboard() {
    // A phone reads inputmode when the field gets the focus, and opens the keyboard only during the tap
    inputRef.current?.blur()
    flushSync(() => setLetters(!letters))
    inputRef.current?.focus()
  }

  return (
    <div className="flex flex-col">
      <Input {...props} ref={inputRef} kind="idNumber" {...(letters && { inputMode: 'text' })} />
      {/* Not on a computer: its keyboard has everything */}
      <button
        type="button"
        onClick={changeKeyboard}
        className="inline-flex min-h-11 cursor-pointer items-center self-start rounded-lg px-1 text-sm text-primary underline underline-offset-4 pointer-fine:hidden"
      >
        {letters ? messages.fields.onlyDigits : messages.fields.withLetters}
      </button>
    </div>
  )
}
