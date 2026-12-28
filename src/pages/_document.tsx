import { Head, Html, Main, NextScript } from 'next/document'

/** Only for _error.tsx: all other pages are in src/app */
export default function Document() {
  return (
    <Html lang="ar" dir="rtl">
      <Head />
      <body>
        <Main />
        <NextScript />
      </body>
    </Html>
  )
}
