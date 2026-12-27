// The operations of admin and teachers after which the site may move a student up, that compare a result with the grades,
// or that take grades away from another class.
// They reach the grades, also hidden ones, through later-specs.ts. So nothing for students may import this file, and
// index.ts does not have them: tests/unit/answer-secrecy.test.ts
export { markAddedByMistake } from './mistakes'
export { setNextClass } from './next-class'
export { cancelRecitation, changeRecitation, recordRecitation } from './recitations'
export { undoMembership } from './undo'
export { recordYearResult, withdrawYearResult } from './year-results'
