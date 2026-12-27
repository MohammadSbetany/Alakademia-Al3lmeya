import { z } from 'zod'
import { changeInput } from '@/lib/academics'
import { requireAuth, requireRole } from '@/lib/auth'
import { PRIVATE_HEADERS } from '@/lib/books'
import { getMarks } from '@/lib/ready-results'

/** The exams of one page, and the class of its filter */
const input = z.object({ exams: z.array(changeInput.id).min(1).max(20), classId: changeInput.id.nullable() })

/** 5.3: an open page asks whether it is still current. The answer has only hashes: no name, title or date */
export async function GET(request: Request): Promise<Response> {
  const { user } = await requireAuth()
  requireRole(user, ['ADMIN'])

  const query = new URL(request.url).searchParams
  const parsed = input.safeParse({ exams: query.getAll('exam'), classId: query.get('class') })
  if (!parsed.success) return new Response(null, { status: 400, headers: PRIVATE_HEADERS })
  return Response.json(await getMarks(parsed.data.exams, parsed.data.classId), { headers: PRIVATE_HEADERS })
}
