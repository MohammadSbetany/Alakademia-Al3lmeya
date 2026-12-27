'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import type { SubjectBook } from '@/lib/book-admin'
import { messages } from '@/lib/i18n'
import { BookUploader, type UploadChoice } from './BookUploader'
import { EditionCard } from './EditionCard'
import { PublishDialog, type PublishKind } from './PublishDialog'

const texts = messages.books

/** The page of the book of one subject: the upload, the files that wait, and the editions */
export function SubjectBookManager({ book }: { book: SubjectBook }) {
  const { subject, version, editions, waiting, years } = book
  const router = useRouter()
  // What admin chose before the upload of a file
  const [intents, setIntents] = useState<Record<string, PublishKind>>({})
  // Here and not in a card, because the card can be gone after its change
  const [notice, setNotice] = useState<{ text: string } | null>(null)
  const noticeRef = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (notice) noticeRef.current?.focus()
  }, [notice])
  const saved = (text: string) => setNotice({ text })

  const choices: UploadChoice[] = editions.length === 0
    ? [{ key: 'first', label: texts.upload }]
    : [
        { key: 'replace', label: texts.replace, help: texts.replaceHelp },
        { key: 'edition', label: texts.addEdition, help: texts.addEditionHelp },
      ]

  return (
    <div className="flex flex-col gap-5">
      {notice && (
        <p ref={noticeRef} tabIndex={-1} role="status" className="rounded-xl border border-primary bg-tint px-5 py-3 font-bold">
          {notice.text}
        </p>
      )}
      {editions.length === 0 && <p>{texts.none}</p>}
      <BookUploader
        subjectId={subject.id}
        choices={choices}
        onReady={(uploadId, choice) => {
          setNotice(null)
          setIntents((now) => ({ ...now, [uploadId]: choice as PublishKind }))
          router.refresh()
        }}
      />
      {waiting.map((file) => (
        <PublishDialog
          key={file.id}
          subject={subject}
          version={version}
          file={file}
          editions={editions}
          years={years}
          intent={intents[file.id]}
          onDone={saved}
        />
      ))}
      {editions.length > 0 && (
        <section aria-labelledby="editions" className="flex flex-col gap-3">
          <h2 id="editions" className="text-xl font-bold">
            {texts.admin.editions}
          </h2>
          {editions.map((edition) => (
            <EditionCard
              key={edition.id}
              subject={subject}
              version={version}
              edition={edition}
              years={years}
              onDone={saved}
            />
          ))}
        </section>
      )}
    </div>
  )
}
