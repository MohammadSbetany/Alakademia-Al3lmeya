import { z } from 'zod'
import { requireAuth, requireRole } from '@/lib/auth'
import { getMarks } from '@/lib/ready-results'

const input = z.object({ exams: z.array(z.uuid()).min(1).max(20), classId: z.uuid().nullable() })

/** 5.3. Only marks: no name, title or date */
export async function GET(request: Request): Promise<Response> {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const query = new URL(request.url).searchParams
  const parsed = input.safeParse({ exams: query.getAll('exam'), classId: query.get('class') })
  if (!parsed.success) return new Response(null, { status: 400 })
  return Response.json(await getMarks(parsed.data.exams, parsed.data.classId), { headers: { 'Cache-Control': 'private, no-store' } })
}
