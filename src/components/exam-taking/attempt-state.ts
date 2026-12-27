import type { StudentQuestion } from '@/lib/db/queries/exam-view'

export type Shown = StudentQuestion & { added: boolean; corrected: boolean }
export type Choice = [questionId: string, optionKey: number, page: number, place: number]
export type AttemptState =
  | {
      state: 'RUNNING'
      left: number; endsAt: string; tag: string
      questions?: Shown[]
      page?: number; answers?: Choice[]
      newer?: Choice[]
    }
  | { state: 'ENDED'; by: 'SUBMITTED' | 'TIME' | 'REPLACED' | 'WITHDRAWN'; at: string; lost: number }
  | { state: 'CANCELLED' } | { state: 'OTHER_PAGE' }
