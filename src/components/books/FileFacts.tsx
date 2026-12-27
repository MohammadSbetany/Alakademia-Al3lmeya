import type { ShownFile } from '@/lib/book-admin'
import { fillText, messages } from '@/lib/i18n'

const texts = messages.books.admin

/** 1.7 and 2.9: what admin sees of a file */
export function FileFacts({ file }: { file: ShownFile }) {
  const facts = [
    // A name in Latin letters and one in Arabic both read in their own direction
    [texts.fileName, <bdi key="name">{file.name}</bdi>],
    [texts.pageCount, file.pageCount],
    [texts.fileSize, fillText(messages.books.size, { size: file.megabytes })],
    [texts.uploadedOn, file.uploadedOn],
    [texts.uploadedBy, file.uploadedBy],
  ] as const
  return (
    <dl className="flex flex-col gap-1">
      {facts.map(([name, value]) => (
        <div key={name} className="flex gap-2">
          <dt className="shrink-0 text-muted">{name}:</dt>
          <dd className="min-w-0 break-words">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** The pages of one file in the reader of admin, also before it is published */
export const viewPath = (fileId: string) => `/admin/books/files/${fileId}`
