import type { NextPageContext } from 'next'
import Head from 'next/head'
import { messages } from '@/lib/i18n'

type Props = { status: number }

/**
 * In place of the English page of Next.js, for what it answers before the proxy and the pages of the site: an address that
 * it cannot read, such as /admin/classes/%FF, and an error of the proxy itself. The styles of the site are not loaded here.
 */
export default function EarlyErrorPage({ status }: Props) {
  const title = status < 500 ? messages.notFound.title : messages.failed.title
  return (
    <main style={{ maxWidth: '28rem', margin: '0 auto', padding: '2.5rem 1rem', textAlign: 'center', fontFamily: 'sans-serif', lineHeight: 1.7 }}>
      <Head>
        <title>{title}</title>
      </Head>
      <h1 style={{ fontSize: '1.5rem' }}>{title}</h1>
      {status >= 500 && <p>{messages.failed.text}</p>}
      <a href="/" style={{ display: 'inline-block', padding: '0.75rem', fontWeight: 'bold' }}>{messages.notFound.toStart}</a>
    </main>
  )
}

EarlyErrorPage.getInitialProps = ({ res }: NextPageContext): Props => ({ status: res?.statusCode ?? 500 })
