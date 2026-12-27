import { currentAlarms } from '@/lib/operations'

/** One word for a watch service, also without a login: never which alarm it is or since when (security-operations 5.2) */
export async function GET() {
  const alarms = await currentAlarms()
  const isGood = alarms !== null && alarms.every(({ since }) => since === null)
  return new Response(isGood ? 'ok' : 'alarm', { status: isGood ? 200 : 503, headers: { 'Cache-Control': 'no-store' } })
}
