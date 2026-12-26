import type { ReactNode } from 'react'
import { messages } from '@/lib/i18n'

/** The frame of the pages that visitors see: login and activation */
export function AuthPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto flex max-w-md flex-col gap-6 px-4 py-10">
      <header className="flex flex-col gap-1 text-center">
        <p className="font-bold text-primary">{messages.app.name}</p>
        <h1 className="text-2xl font-bold">{title}</h1>
      </header>
      {children}
    </main>
  )
}
