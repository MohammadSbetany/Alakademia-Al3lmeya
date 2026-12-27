import { randomUUID as id } from 'node:crypto'
import type { Prisma } from '@/generated/prisma/client'
import { toColumn } from '@/lib/academics/calendar'
import { db } from '@/lib/db'
import { ownerDb } from '../../setup/owner-db'

/** The same seed gives the same world, except for the IDs */
export function random(seed: number) {
  let a = seed
  const next = () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return {
    next,
    chance: (p: number) => next() < p,
    int: (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: <T>(l: T[]) => l[Math.floor(next() * l.length)],
  }
}
export const NOW = new Date('2027-07-05T10:00:00Z')
const D = toColumn,
  HOUR = 3_600_000
const chunk = async <T>(all: T[], save: (part: T[]) => Promise<unknown>) => {
  for (let i = 0; i < all.length; i += 1500) await save(all.slice(i, i + 1500))
}

type Off = { id: string; subjectId: string; semester: 'FIRST' | 'SECOND'; year: number; exams: Ex[] }
type Ex = {
  id: string
  type: string
  percentage: number
  startsAt: Date | null
  endsAt: Date | null
  published: boolean
  cancelled: boolean
  corrected: boolean
  questions: { row: string; points: number }[]
}

/** Rows that keep every constraint of the database, but otherwise in all combinations, also strange ones */
export async function randomWorld(seed: number, studentCount: number) {
  const r = random(seed)
  const admin = id()
  await db.user.create({
    data: { id: admin, fullName: 'admin', phoneNumber: '0599000000', idNumberHmac: id(), idNumberLast4: '0000', role: 'ADMIN' },
  })
  const years: Record<number, string> = {}
  for (const y of [2024, 2025, 2026]) {
    const known = await db.academicYear.findFirst({ where: { startDate: D(`${y}-09-01`) } }) // Of the seed before
    years[y] = known?.id ?? id()
    const passMark = r.pick([60, 60, 55, 67])
    if (!known)
      await db.academicYear.create({
        data: {
          id: years[y],
          startDate: D(`${y}-09-01`),
          endDate: D(`${y + 1}-06-30`),
          semester1Start: D(`${y}-09-01`),
          semester1End: D(`${y + 1}-01-15`),
          semester2Start: D(`${y + 1}-02-01`),
          semester2End: D(`${y + 1}-06-30`),
          passMark,
        },
      })
  }
  const subjects = Array.from({ length: 24 }, (_, i) => ({
    id: id(),
    name: `مادة ${seed} ${i}`,
    studyYear: Math.floor(i / 6) + 1,
    semester: i % 6 < 3 ? ('FIRST' as const) : ('SECOND' as const),
  }))
  await db.subject.createMany({ data: subjects.map(({ id, name }) => ({ id, name })) })
  const questions: { id: string; subjectId: string }[] = subjects.flatMap((s) =>
    [1, 2, 3].map(() => ({ id: id(), subjectId: s.id }))
  )
  await db.$transaction(async (tx) => {
    await tx.question.createMany({
      data: questions.map((q) => ({
        id: q.id,
        subjectId: q.subjectId,
        version: 1,
        exactKey: q.id,
        similarKey: q.id,
        searchText: q.id,
        addedById: admin,
        createdAt: D('2024-09-01'),
      })),
    })
    await tx.questionVersion.createMany({
      data: questions.map((q) => ({
        questionId: q.id,
        number: 1,
        text: `س ${q.id}`,
        options: ['أ', 'ب', 'ج', 'د'],
        optionKeys: [1, 2, 3, 4],
        exactKey: q.id,
        similarKey: q.id,
        savedById: admin,
        createdAt: D('2024-09-01'),
      })),
    })
    await tx.answerKey.createMany({
      data: questions.map((q) => ({ questionId: q.id, number: 1, correctKey: 1, difficulty: 'MEDIUM' as const })),
    })
  })

  const offerings: Off[] = [],
    classes: { id: string; year: number; studyYear: number; links: Off[] }[] = [],
    links: Prisma.ClassSubjectCreateManyInput[] = []
  const share = () => r.pick([0, 10, 20, 30, 33.33, 40, 40, 50, 12.5])
  for (const y of [2024, 2025, 2026])
    for (let studyYear = 1; studyYear <= 4; studyYear++) {
      let first: Off[] = []
      for (let k = 0; k < 2; k++) {
        const c = { id: id(), year: y, studyYear, links: [] as Off[] }
        const only = r.chance(0.2) ? 'SECOND' : null // The site started in the middle of the year (9.8)
        for (const s of subjects.filter((x) => x.studyYear === studyYear && (!only || x.semester === only))) {
          const shared = k === 1 && r.chance(0.3) ? first.find((o) => o.subjectId === s.id) : undefined
          const semester =
            !shared && r.chance(0.15) ? (s.semester === 'FIRST' ? 'SECOND' : 'FIRST') : (shared?.semester ?? s.semester)
          const o: Off = shared ?? { id: id(), subjectId: s.id, semester, year: y, exams: [] }
          if (!shared) offerings.push(o)
          c.links.push(o)
          links.push({
            classId: c.id,
            offeringId: o.id,
            subjectId: s.id,
            semester: o.semester,
            createdAt: r.chance(0.04) ? NOW : D(`${y}-09-01`),
            removedAt: r.chance(0.02) ? NOW : null,
          })
        }
        if (k === 0) first = c.links
        classes.push(c)
      }
    }
  await db.class.createMany({
    data: classes.map((c) => ({ id: c.id, name: `صف ${c.id}`, academicYearId: years[c.year], studyYear: c.studyYear })),
  })
  const normal = () => r.chance(0.5)
  await db.offering.createMany({
    data: offerings.map((o) => ({
      id: o.id,
      subjectId: o.subjectId,
      academicYearId: years[o.year],
      semester: o.semester,
      activitiesPercentage: normal() ? 20 : share(),
    })),
  })
  await db.classSubject.createMany({ data: links })
  const examRows: Prisma.ExamCreateManyInput[] = [],
    examQuestions: Prisma.ExamQuestionCreateManyInput[] = []
  for (const o of offerings) {
    const base = Date.parse(o.semester === 'FIRST' ? `${o.year}-10-20T09:00:00Z` : `${o.year + 1}-02-25T09:00:00Z`)
    for (const type of ['MIDTERM', 'FINAL', ...(r.chance(0.3) ? ['ADDITIONAL'] : []), ...(r.chance(0.2) ? ['DEMO'] : [])]) {
      const startsAt = r.chance(0.04)
          ? new Date(NOW.getTime() + 100 * HOUR)
          : new Date(base + (type === 'FINAL' ? 60 : r.int(0, 30)) * 24 * HOUR),
        dated = r.chance(0.96)
      const e: Ex = {
        id: id(),
        type,
        percentage: type === 'DEMO' ? 0 : normal() ? 40 : share(),
        startsAt: dated ? startsAt : null,
        endsAt: dated ? new Date(startsAt.getTime() + r.int(1, 14) * HOUR) : null,
        published: dated && r.chance(0.95),
        cancelled: r.chance(0.06),
        corrected: r.chance(0.25),
        questions: [],
      }
      const qs = questions.filter((q) => q.subjectId === o.subjectId)
      if (e.published || r.chance(0.5))
        for (const [i, q] of qs.entries()) {
          const row = id(),
            points = r.pick([1, 1, 2, 1.5, 0.75, 7, 3.33])
          const state = i === 2 && r.chance(0.2) ? ('REMOVED' as const) : ('IN' as const)
          if (state === 'REMOVED') e.corrected = true
          examQuestions.push({
            id: row,
            examId: e.id,
            questionId: q.id,
            version: 1,
            position: i + 1,
            points,
            state,
            addedAt: D('2024-09-01'),
          })
          e.questions.push({ row, points })
        }
      o.exams.push(e)
      const done = e.endsAt !== null && e.published && e.endsAt.getTime() + 24 * HOUR <= NOW.getTime()
      examRows.push({
        id: e.id,
        offeringId: o.id,
        type: type as 'DEMO',
        name: type === 'ADDITIONAL' || type === 'DEMO' ? type : null,
        percentage: e.percentage,
        startsAt: e.startsAt,
        endsAt: e.endsAt,
        durationMinutes: 60,
        publishedAt: e.published ? D('2024-09-01') : null,
        cancelledAt: e.cancelled ? NOW : null,
        correctedAt: e.corrected ? NOW : null,
        releasedAt: done && r.chance(0.4) ? new Date(e.endsAt!.getTime() + 24 * HOUR) : null,
        createdById: admin,
        createdAt: D('2024-09-01'),
      })
    }
  }
  await db.exam.createMany({ data: examRows })
  await chunk(examQuestions, (data) => db.examQuestion.createMany({ data }))

  // Students
  const users: Prisma.UserCreateManyInput[] = [],
    actions: Prisma.StudentActionCreateManyInput[] = [],
    memberships: Prisma.ClassMembershipCreateManyInput[] = [],
    enrollments: Prisma.EnrollmentCreateManyInput[] = []
  const attempts: Prisma.ExamAttemptCreateManyInput[] = [],
    answers: Prisma.ExamAnswerCreateManyInput[] = [],
    makeups: Prisma.ExamMakeupCreateManyInput[] = []
  const entered: Prisma.EnteredGradeCreateManyInput[] = [],
    decisions: Prisma.ExamResultDecisionCreateManyInput[] = [],
    releases: Prisma.GradeReleaseCreateManyInput[] = []
  let clock = Date.parse('2027-01-01T00:00:00Z')
  const tick = () => new Date((clock += 1000))
  for (let n = 0; n < studentCount; n++) {
    const tidy = r.chance(0.6),
      odd = (p: number) => r.chance(tidy ? 0.01 : p)
    const studentId = id(),
      seen = new Set<string>()
    users.push({
      id: studentId,
      fullName: `طالب ${n}`,
      phoneNumber: '0599000000',
      idNumberHmac: id(),
      idNumberLast4: '0000',
      role: 'STUDENT',
    })
    const act = () => {
      const a = id()
      actions.push({ id: a, studentId, recordedById: r.chance(0.7) ? admin : null, createdAt: tick() })
      return a
    }
    let opened = Date.parse('2024-09-01T00:00:00Z') + n
    const member = (
      c: string,
      kind: 'MAIN' | 'SUBJECT_ONLY',
      on: string,
      extra: Partial<Prisma.ClassMembershipCreateManyInput> = {}
    ) => {
      const m = {
        id: id(),
        studentId,
        classId: c,
        kind,
        startedOn: D(on),
        startActionId: act(),
        openedAt: new Date((opened += 60_000)),
        ...extra,
      }
      memberships.push(m)
      return m
    }
    const taken: { subjectId: string; year: number; semester: string; counted: number }[] = []
    const enroll = (
      m: { id: string },
      o: Off,
      counted: number,
      source: 'CLASS' | 'REPEAT' | 'LEFT_OUT' | 'ADMIN',
      on: string,
      extra: Partial<Prisma.EnrollmentCreateManyInput> = {}
    ) => {
      const e = {
        id: id(),
        studentId,
        membershipId: m.id,
        offeringId: o.id,
        countedStudyYear: counted,
        countedYearSource: source,
        startedOn: D(on),
        startActionId: act(),
        createdAt: tick(),
        ...extra,
      }
      enrollments.push(e)
      grades(e.id, o)
      taken.push({ subjectId: o.subjectId, year: o.year, semester: o.semester, counted })
      return e
    }
    const grades = (enrollmentId: string, o: Off) => {
      const missing = odd(0.12)
      const again = seen.has(o.id)
      seen.add(o.id)
      const enter = (examId: string | null) => {
        const times = r.pick([1, 1, 1, 2, 3])
        for (let i = 1; i <= times; i++) {
          const outOf = r.pick([20, 20, 10, 40, 33.33]),
            value =
              i === times && odd(0.1)
                ? null
                : r.chance(0.1)
                  ? outOf
                  : r.chance(0.1)
                    ? 0
                    : r.int(tidy ? Math.floor(outOf * 80) : 0, Math.floor(outOf * 100)) / 100
          entered.push({ enrollmentId, offeringId: o.id, examId, number: i, value, outOf, savedById: admin, savedAt: tick() })
        }
      }
      if (!(missing && r.chance(0.6))) enter(null)
      for (const x of o.exams) {
        if (r.chance(x.published && !(tidy && x.startsAt! > NOW) ? 0.05 : tidy ? 0.97 : 0.5) && x.type !== 'DEMO') enter(x.id)
        let used: { attemptId: string | null; points: number } = { attemptId: null, points: 0 }
        const total = x.questions.reduce((t, q) => t + Math.round(q.points * 100), 0) / 100
        if (x.published && x.startsAt! < NOW && !again) {
          const attempt = (makeupId: string | null, startedAt: Date, endsAt: Date) => {
            const a = id()
            let points = 0
            attempts.push({
              id: a,
              examId: x.id,
              studentId,
              makeupId,
              enrollmentId,
              startedAt,
              endsAt,
              endsSetAt: startedAt,
              questionOrder: [],
            })
            for (const [i, q] of x.questions.entries())
              if (!odd(0.08)) {
                const right = r.chance(tidy ? 0.93 : 0.7)
                if (right) points += Math.round(q.points * 100)
                answers.push({
                  attemptId: a,
                  questionId: q.row,
                  examId: x.id,
                  optionKey: right ? 1 : 2,
                  page: 1,
                  place: i + 1,
                  savedAt: startedAt,
                })
              }
            used = { attemptId: a, points: points / 100 }
          }
          if (!odd(0.12)) attempt(null, x.startsAt!, x.endsAt!)
          if (r.chance(0.07) && x.type !== 'DEMO') {
            const kind = r.pick(['past', 'past', 'withdrawn', 'open'])
            const from = kind === 'open' ? NOW.getTime() - HOUR : x.endsAt!.getTime() + 48 * HOUR,
              m = id()
            if (from < NOW.getTime()) {
              makeups.push({
                id: m,
                examId: x.id,
                studentId,
                startsAt: new Date(from),
                endsAt: new Date(from + 5 * HOUR),
                withdrawnAt: kind === 'withdrawn' ? new Date(from + 2 * HOUR) : null,
                createdById: admin,
                createdAt: D('2024-09-01'),
              })
              if (r.chance(0.7)) attempt(m, new Date(from), new Date(from + (kind === 'open' ? 5 : 1) * HOUR))
            }
          }
        }
        if (total > 0 && x.type !== 'DEMO' && r.chance(0.8)) {
          const points = used.attemptId && x.corrected && r.chance(0.6) ? r.int(0, Math.floor(total * 100)) / 100 : used.points // A corrected exam: the final grade keeps the old points
          decisions.push({
            enrollmentId,
            offeringId: o.id,
            examId: x.id,
            number: 1,
            kind: 'USED',
            attemptId: used.attemptId,
            points,
            total,
            decidedById: admin,
            decidedAt: tick(),
          })
          if (r.chance(0.1))
            decisions.push({
              enrollmentId,
              offeringId: o.id,
              examId: x.id,
              number: 2,
              kind: 'KEPT',
              attemptId: used.attemptId,
              points: used.points,
              total,
              decidedById: admin,
              decidedAt: tick(),
            })
        }
      }
      if (!odd(0.25))
        releases.push({
          enrollmentId,
          releasedAt: NOW,
          releasedById: admin,
          ...(odd(0.08) && { endedAt: NOW, endedById: admin }),
        })
    }

    let studyYear = r.pick([1, 1, 1, 2, 3])
    for (const y of [2024, 2025, 2026].slice(r.pick([0, 0, 1, 2]))) {
      const own = r.pick(classes.filter((c) => c.year === y && c.studyYear === studyYear)),
        on = `${y}-09-01`
      const isLast = y === 2026
      const result = isLast ? (odd(0.05) ? ('PASSED' as const) : null) : r.chance(0.8) ? ('PASSED' as const) : ('STAYED' as const)
      const mistake = r.chance(0.04)
      const transfer = !mistake && r.chance(0.3)
      const day = r.pick([`${y}-11-05`, `${y}-12-01`, `${y + 1}-02-20`, ...(isLast ? [] : [`${y + 1}-05-01`])])
      const left = !transfer && !mistake && r.chance(0.04)
      const resulted = { result, resultAt: new Date(`${y + 1}-07-01T00:00:00Z`), resultActionId: '' }
      const withResult = () => (result ? { ...resulted, resultActionId: act() } : {})
      const main = member(
        own.id,
        'MAIN',
        on,
        transfer
          ? { endedOn: D(day), endKind: 'TRANSFERRED', endActionId: act() }
          : left
            ? { endedOn: D(day), endKind: 'LEFT', endActionId: act() }
            : mistake
              ? { mistakeActionId: act() }
              : withResult()
      )
      const passedBefore = (o: Off) =>
        taken.find(
          (t) =>
            t.subjectId === o.subjectId &&
            (t.year < o.year || (t.year === o.year && t.semester === 'FIRST' && o.semester === 'SECOND'))
        )
      const target = transfer
        ? member(
            r.pick(classes.filter((c) => c.year === y && c.studyYear === studyYear && c.id !== own.id)).id,
            'MAIN',
            day,
            withResult()
          )
        : null
      const targetClass = target && classes.find((c) => c.id === target.classId)!
      for (const o of own.links) {
        if (odd(0.08)) continue // Left out
        const earlier = passedBefore(o),
          ends = (o.semester === 'FIRST' ? `${y + 1}-01-15` : `${y + 1}-06-30`) > day
        const source = earlier ? ('REPEAT' as const) : ('CLASS' as const),
          counted = earlier?.counted ?? studyYear
        if (target && ends) {
          const twin = targetClass!.links.find((x) => x.subjectId === o.subjectId)
          if (!twin) {
            enroll(main, o, counted, source, on, { endedOn: D(day), endKind: 'TRANSFERRED', endActionId: act() })
            continue
          }
          if (twin.id === o.id) {
            enroll(target, o, counted, source, on)
            continue
          }
          const old = enroll(main, o, counted, source, on, { endedOn: D(day), endKind: 'TRANSFERRED', endActionId: act() })
          // Without the action of the transfer it was undone, so nothing moves
          const link = { transferredFromId: old.id, ...(!odd(0.1) && { startActionId: old.endActionId! }) }
          if (twin.semester === o.semester) enroll(target, twin, counted, source, day, link)
          else if (r.chance(0.5)) enroll(target, twin, counted, source, day)
        } else
          enroll(
            main,
            o,
            counted,
            source,
            on,
            left && ends
              ? { endedOn: D(day), endKind: 'LEFT', endActionId: act() }
              : mistake
                ? { endedOn: D(on), endKind: 'MISTAKE', endActionId: act() }
                : {}
          )
      }
      // Single subjects with another class: repeats, subjects of another year, left-out ones
      if (r.chance(0.35)) {
        const other = r.pick(classes.filter((c) => c.year === y && c.studyYear !== studyYear))
        const single = member(
          other.id,
          'SUBJECT_ONLY',
          on,
          isLast ? {} : { result: r.pick(['PASSED', 'STAYED'] as const), resultAt: resulted.resultAt, resultActionId: act() }
        )
        for (const o of other.links.filter(() => r.chance(0.4))) {
          if (taken.some((t) => t.subjectId === o.subjectId && t.year === y)) continue
          const earlier = passedBefore(o),
            missedYear = other.studyYear < studyYear
          enroll(single, o, earlier?.counted ?? other.studyYear, earlier ? 'REPEAT' : missedYear ? 'LEFT_OUT' : 'ADMIN', on)
        }
      }
      if (result === 'PASSED' && studyYear < 4) studyYear += 1
      if (mistake) studyYear = r.int(1, 4)
    }
  }
  await chunk(users, (data) => db.user.createMany({ data }))
  await chunk(actions, (data) => db.studentAction.createMany({ data }))
  await chunk(memberships, (data) => db.classMembership.createMany({ data }))
  await chunk(enrollments, (data) => db.enrollment.createMany({ data }))
  await chunk(makeups, (data) => db.examMakeup.createMany({ data }))
  await chunk(attempts, (data) => db.examAttempt.createMany({ data }))
  await chunk(answers, (data) => db.examAnswer.createMany({ data }))
  await chunk(entered, (data) => db.enteredGrade.createMany({ data }))
  await chunk(decisions, (data) => db.examResultDecision.createMany({ data }))
  await chunk(releases, (data) => db.gradeRelease.createMany({ data }))
  await ownerDb.$executeRaw`ANALYZE`
  return {
    admin,
    students: users.map((u) => u.id!),
    counts: {
      enrollments: enrollments.length,
      attempts: attempts.length,
      answers: answers.length,
      entered: entered.length,
      releases: releases.length,
      exams: examRows.length,
    },
  }
}
