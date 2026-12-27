import type { Prisma } from '@/generated/prisma/client'
import type { Change } from '@/lib/academics/change'
import type { StoredContent } from '@/lib/question-bank/content'
import type { BankQuestion } from '@/lib/question-bank/outcome'
import { questionKeys } from '@/lib/question-bank/text'

// The questions of a bank, their versions and their answer keys, for the operations.
// Only for admin and the teachers of the subject: this file reads answer_keys. No file for students may import it

type Tx = Prisma.TransactionClient
type Writer = Pick<Change, 'tx' | 'now' | 'actorId'>

/** The version of the bank, or the one with this number */
export async function loadVersion(tx: Tx, questionId: string, number?: number): Promise<BankQuestion | null> {
  const question = await tx.question.findUnique({ where: { id: questionId }, select: { version: true, hiddenAt: true } })
  if (!question) return null
  const version = await tx.questionVersion.findUnique({
    where: { questionId_number: { questionId, number: number ?? question.version } },
    select: { number: true, text: true, options: true, optionKeys: true, answerKey: true },
  })
  if (!version?.answerKey) return null
  const { text, options, optionKeys, answerKey } = version
  return {
    id: questionId, version: version.number, hidden: question.hiddenAt !== null,
    text, options, optionKeys, correctKey: answerKey.correctKey, difficulty: answerKey.difficulty,
  }
}

export const findQuestionPlace = (tx: Tx, id: string) =>
  tx.question.findUnique({ where: { id }, select: { subjectId: true, addedById: true } })

/** Another question of the bank with the same key. The oldest one, so everybody sees the same */
export async function findByKey(
  tx: Tx,
  subjectId: string,
  key: { exactKey: string } | { similarKey: string },
  exceptId: string | null
): Promise<BankQuestion | null> {
  const found = await tx.question.findFirst({
    where: { subjectId, ...key, ...(exceptId && { id: { not: exceptId } }) },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true },
  })
  return found && loadVersion(tx, found.id)
}

/** The only way to add one version. The answer key belongs to it, and neither ever changes */
export async function writeVersion(
  { tx, now, actorId }: Writer,
  questionId: string,
  number: number,
  { text, options, optionKeys, correctKey, difficulty }: StoredContent,
  /** 10.4: a correction that the bank does not have */
  onlyForExamId: string | null = null
): Promise<void> {
  const { exactKey, similarKey } = questionKeys({ text, options })
  await tx.questionVersion.create({
    data: {
      questionId, number, text, options, optionKeys, exactKey, similarKey, onlyForExamId, savedById: actorId!, createdAt: now,
    },
  })
  await tx.answerKey.create({ data: { questionId, number, correctKey, difficulty } })
}

/** Also counts the versions that only an exam has */
export async function nextVersion(tx: Tx, questionId: string): Promise<number> {
  const { _max } = await tx.questionVersion.aggregate({ where: { questionId }, _max: { number: true } })
  return (_max.number ?? 0) + 1
}

/** The question and version 1 point to each other. The database checks this at the end of the transaction */
export async function addQuestion(writer: Writer, subjectId: string, id: string, content: StoredContent): Promise<void> {
  const { tx, now, actorId } = writer
  await tx.question.create({
    data: { id, subjectId, version: 1, ...questionKeys(content), addedById: actorId!, createdAt: now },
  })
  await writeVersion(writer, id, 1, content)
}

/** The bank shows this version from now on */
export async function useVersion(tx: Tx, id: string, version: number, content: StoredContent): Promise<void> {
  await tx.question.update({ where: { id }, data: { version, ...questionKeys(content) } })
}

/** False: it was so already */
export async function changeHidden(tx: Tx, id: string, hidden: boolean, now: Date): Promise<boolean> {
  const { count } = await tx.question.updateMany({
    where: { id, hiddenAt: hidden ? null : { not: null } },
    data: { hiddenAt: hidden ? now : null },
  })
  return count > 0
}
