import { messages } from '@/lib/i18n'

const { auth, failed } = messages

// No script and no style, so it needs no nonce. The empty address of the link is the page itself, so nothing of the
// request comes back in the answer
const PAGE = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${auth.busy}</title>
</head>
<body>
<main>
<h1>${auth.busy}</h1>
<h2><a href="">${failed.retry}</a></h2>
</main>
</body>
</html>
`

/** The answer of a request that a limit refused: a page when a person sees it, else JSON for the code that asked */
export function busyAnswer(request: Headers, retryAfter: number): Response {
  const isPage = request.get('sec-fetch-mode') === 'navigate' || request.get('accept')?.includes('text/html')
  return new Response(isPage ? PAGE : JSON.stringify({ success: false, error: 'auth.busy' }), {
    status: 429,
    headers: {
      'Content-Type': isPage ? 'text/html; charset=utf-8' : 'application/json',
      'Retry-After': String(retryAfter),
      'Cache-Control': 'no-store',
    },
  })
}
