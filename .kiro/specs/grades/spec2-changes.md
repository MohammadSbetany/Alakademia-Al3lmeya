# Changes to spec 2 `academic-structure` for `grades`

Tasks 37 to 40 are not built yet, so only texts change. `recordYearResultIn`, `placeStudentIn`, `afterCommit` and `LeftOut.semester` are in `prototype/earlier-specs.patch` of `grades` and were run there. `planPlacement`, `placeAfter` and `resultWarnings` were not built. Nothing of the approved behaviour for admin changes.

## 1. The two open points

| Point | Decision |
|-------|----------|
| AS 8.11 lets a subject-only membership get a result only when no subject is active. GR 10.11 records it before the end of the semester | The condition stays **for admin**. An **automatic** change needs instead that every enrollment of the membership that did not end early has a final grade. `grades` checks this before it calls. As for a main class (14.5), the result completes the active enrollments |
| Does the automatic move wait for subjects with other classes? | **Yes** (GR 10.1): every enrollment of the student in that academic year that did not end early needs a final grade, also those with other classes. Spec 2 checks nothing for it: `grades` decides whether it records the result. Nothing in spec 2 may record an automatic result on its own |

## 2. `requirements.md`

**8.11**, replace with:

> 8.11 WHEN a subject-only membership has no active enrollment and at least one completed enrollment, THE system SHALL let admin record its result by hand, and show the note "ناجح فقط إذا نجح الطالب في كل المواد التي أخذها مع هذا الصف". An automatic change (spec 8) SHALL record, change or withdraw this result also while the membership has active enrollments, but only when every enrollment that did not end early has a final grade, or to withdraw a result whose grades are no longer all final

**14.13**, add at the end:

> This does not apply to an automatic change of the result of a subject-only membership: no class depends on that result

**15.2**, add at the end, below the table:

> For a student whose automatic placement was stopped, THE system SHALL also show the text of every warning that stopped it (spec 8, 10.3)

**21.10**, replace with:

> 21.10 THE system SHALL have one single operation that records, changes or withdraws a year result and one that places a student, both used by the admin pages and later by spec 8, with the same checks and audit entries. Only 8.11 and 14.13 differ for an automatic change

**1.11** stays. W17 does not come up for the case of 14.13, so nothing is added to `AUTOMATIC_GOES_ON`.

## 3. `design.md`

**§7.8, step 1**, replace with:

> 1. Not for a membership marked as a mistake. A subject-only membership needs no active and at least one completed enrollment (8.11). Otherwise `staleData`. An automatic change skips this condition: `grades` has checked under the same locks that every grade is final.

**§7.8, step 3**, last sentence, replace with:

> W17: the result changes and there is a later main membership, except for an automatic change of a subject-only membership (14.13).

**§7.8**, add after step 5:

> 6. Two exported forms. `recordYearResult(ctx, input)` opens the change. `recordYearResultIn(c, input)` does the work inside a change that is open already; `result: null` withdraws. `grades` uses the second one, because it must read the grades under the same lock. The same for `placeStudent` and `placeStudentIn`. Neither is exported to a Server Action.
> 7. For admin, the warnings of `resultWarnings(tx, student, membership, result)` from `later-specs.ts` are added before `groupWarnings()`. It returns nothing until spec 8 adds W53 and W54.

**§7.8, `withdrawYearResult`**, add:

> For a subject-only membership in an automatic change, only the three result columns are cleared and W9 is not checked: no class and no place depends on it. If admin opened another subject-only membership in the same class since then, the unique index refuses it, and the student is on the list of GR 10.6.

**§6.1**, add to the list of locks:

> Spec 8 takes the subject rows of the student `FOR SHARE` after the lock `academic-structure`. No operation of spec 6 or 8 may ask for the lock `academic-structure` while it holds a subject row.

**§6.1, `Change`**, add the field:

```typescript
  /** Runs after the commit, one after the other. An error in here changes neither the answer nor what was saved (grades 10.12) */
  afterCommit: (() => Promise<void>)[]
```

> `runChange` creates the list new for every try, and runs it after `$transaction` has returned. It catches and logs an error of each function by itself, outside the handling of deadlocks. Otherwise a deadlock in there would run the saved change a second time.

**§8.1, `LeftOut`**, add `semester: Semester`, the semester of the class subject: `found.set(…, { …, semester: o.semester, … })`. GR 9.2 needs it.

**§9, "For spec 8"**, replace items 1, 2 and 4 with:

> 1. It calls `recordYearResultIn` and `placeStudentIn` inside its own `runChange` with `actor: 'automatic'` and `ipAddress: null`, one student per call. The checks, warnings and audit entries are the same as for admin (21.10). The audit entry has `automatic: true` and no user.
> 2. If `placeStudentIn` returns `warnings`, the student stays on the waiting list with these reasons (21.11). The result stays, because it was saved in its own transaction. `planPlacement(tx, input)`, the part of `placeStudentIn` before saving, gives the same warnings without a change: the waiting list shows them for its 20 students.
> 4. It tries again after a passed year 3 recitation, a new next class and a reactivated account. These three operations call `placeAfter(c, studentIds)` from `later-specs.ts` before they return; it does nothing until spec 8. A second call after a success places nobody twice.

**Item 3** stays: the valid next class with all its subjects. A student who took one of these subjects before is not placed automatically, as in `placeStudents` (15.12).

## 4. `tasks.md`

**Task 37**, replace the first two lines and add to the tests:

> - One operation for one or several memberships, as `recordYearResult(ctx, …)` and `recordYearResultIn(c, …)`. Add the empty `resultWarnings()` to `later-specs.ts` and `afterCommit` to `Change`.
> - Prototype: `recordYearResultIn` in `.kiro/specs/grades/prototype/earlier-specs.patch`. Extend it to several memberships
> - Tests, in addition: an automatic result of a subject-only membership with an active subject is saved, the same by admin is `staleData`; an automatic change of it with a later main class goes on, the same for a main class stops with W17; an error in `afterCommit` leaves the saved change and the answer as they are; `afterCommit` runs once after a deadlock

**Task 38**, add:

> - `result: null` in `recordYearResultIn`. Test: an automatic withdrawal for a subject-only membership, also of a deactivated student

**Task 39**, add:

> - Split `placeStudentIn` into `planPlacement(tx, input)` and saving. Export `placeStudentIn`

**Task 40**, add:

> - The empty `placeAfter()` in `later-specs.ts`, called by the year 3 recitation (task 45), the next class and the reactivation of an account
> - Test: `planPlacement` gives the same warnings as the stopped placement and changes nothing

**Tasks 41 and 42**: nothing now. Spec 8 adds the grades, W53 and W54 to the results page, and to the waiting list the texts of the warnings and the button "إعادة المحاولة".

**Task 44**: nothing now. Spec 8 fills `hasAcademicRecords()`.

**Task 45**, add:

> - A passed year 3 recitation calls `placeAfter()`

**Built tasks**: `leftOutSubjects()` in `rules.ts` gets `semester` (one line and its test). `insertYear` copies `pass_mark` when spec 8 adds the column.
