import type { Change } from '@/lib/academics/change'

/**
 * 3.7: after a change of the duration, the end of the exam or a makeup exam, with the exam locked by lockExam().
 * Only running attempts move, so an ended one never opens again (3.8). A deadline that has passed becomes the moment of this change.
 */
export async function moveDeadlines(c: Change, examId: string): Promise<void> {
  await c.tx.$executeRaw`
    UPDATE exam_attempts a SET ends_at = n.ends_at, ends_set_at = ${c.now}::timestamptz
    FROM (
      SELECT x.id, GREATEST(${c.now}::timestamptz, LEAST(x.started_at + e.duration_minutes * interval '1 minute', COALESCE(m.ends_at, e.ends_at))) AS ends_at
      FROM exam_attempts x JOIN exams e ON e.id = x.exam_id LEFT JOIN exam_makeups m ON m.id = x.makeup_id
      WHERE x.exam_id = ${examId}::uuid AND x.end_kind IS NULL AND x.ends_at > ${c.now}::timestamptz
    ) n WHERE n.id = a.id AND n.ends_at <> a.ends_at`
}

/** 9.5: only for a running attempt. An ended one keeps how it ended */
export async function endWithdrawn(c: Change, makeupId: string): Promise<void> {
  await c.tx.examAttempt.updateMany({
    where: { makeupId, endKind: null, endsAt: { gt: c.now } }, data: { endsAt: c.now, endsSetAt: c.now, endKind: 'WITHDRAWN' },
  })
}
