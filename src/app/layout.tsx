import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
import { WaitSign } from '@/components/connection/WaitSign'
import { Announcer } from '@/components/ui/Announcer'
import { messages } from '@/lib/i18n'
import './globals.css'

export const metadata: Metadata = {
  title: messages.app.name,
}

// No maximum scale, so users can zoom
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
}

const PRELOADED_FONTS = [
  '/fonts/IBMPlexSansArabic-Regular.woff2',
  '/fonts/IBMPlexSansArabic-Bold.woff2',
]

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // data-loading: until the code of the page is here (WaitSign)
    <html lang="ar" dir="rtl" data-loading="">
      <head>
        {PRELOADED_FONTS.map((href) => (
          <link key={href} rel="preload" href={href} as="font" type="font/woff2" crossOrigin="anonymous" />
        ))}
      </head>
      <body>
        <WaitSign />
        {children}
        <Announcer />
      </body>
    </html>
  )
}
