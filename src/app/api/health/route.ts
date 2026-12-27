/** The site runs (security-operations 5.1). Never asks the database: a slow one must not make the host restart the site */
export async function GET() {
  return new Response('ok', { headers: { 'Cache-Control': 'no-store' } })
}
