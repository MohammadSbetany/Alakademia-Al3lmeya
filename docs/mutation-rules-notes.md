# Breaking the rules on purpose: notes (state of the second stop, 2026-12-28)

The breaks were only in copies in the scratchpad, never in this branch. No rule was found wrong so far.

Counts by batch: {"1 caught":97,"1 missed":20,"2 caught":78,"2 missed":2,"2 unclear":7,"3 caught":114,"3 missed":3,"3 unclear":3,"4 caught":29,"4 unclear":4,"4 missed":3}

Not run: 
- batch 1 (0): 
- batch 2 (24): rul-next-start, rul-wait-stayed, rul-w11-dropped, rec3-inuse-order, rec3-inuse-created, rec3-cancelled, rec3-any, rec3-future, rec3-today, rec3-teacher-again, rec3-place, yr-w13, yr-w14, fact-demo, fact-cancelled, fact-old-entry, fact-old-decision, fact-ended-release, fact-makeup-border, fact-makeup-withdrawn, fact-undone-transfer, chg-pct-demo, chg-open-mistake, chg-byhand
- batch 3 (36): pr-count-version, lim-pair, lim-pair-4, lim-phone, lim-phone-19, lim-id, lim-id-19, lim-ip, lim-ip-199, lim-window-short, lim-window-long, lim-success-clears-phone, lim-success-keeps, lim-no-lock-row, lim-lock-border, lim-pending, mask-5, mask-none, fm-rounded, fm-zero-total, fm-open-makeup, fm-admin, rdy-additional, rdy-demo, rdy-early-list, rdy-early-answers, rdy-removed-question, rdy-deactivated, rdy-early-choices, res-visible, res-running, res-own, pr-count-5, pr-count-30, pr-count-31, pr-limit-action
- batch 4 (64): sv-count-place, sv-newer-place, sv-newer-page, in-required, in-optional, in-max, in-max-over, in-box-border, in-other-list, in-order, in-double-box, in-complete-optional, in-complete-blank, in-complete-all, mask-lib, mask-last5, mask-person, mask-picker, mask-subject, mask-makeup, un-other-action, un-losing, un-losing-chain, un-losing-closed, un-losing-reopened, un-kind, un-opened-at, un-transfers, un-moves-back, un-gone-silent, co-reason, co-open, co-today, co-future, co-first-day, co-before-start, co-judged-today, co-own-first-day, co-same-class, co-main-only, co-started, co-started-again, co-close-moves, co-close-back, co-w9, co-w10, co-w11-open, co-w11-earlier, co-overlap, co-overlap-closed, co-overlap-self, co-close-ends, co-gone-border, co-gone-any, co-last, co-below, co-other-end, co-moved-mistake, co-moved-ended, co-empty, co-empty-main, co-twice, co-w1, co-w1-added

Not caught by the tests of that moment: sub-total-graded, sub-own-unreleased-shown, sub-own-activities-shown, sub-shown-without, sub-used-zero-part (test verified), avg-leftout-now (test verified), sub-pending-zero-part (test verified), avg-ended-counts (test verified), avg-mistake-counts (test verified), avg-leftout-own (test verified), sit-mistake (test verified), avg-passed-any (test verified), sit-only-ended (test verified), sub-same-attempt (test verified), sit-w53 (test verified), stu-partial-zero-part (test verified), stu-pass-hidden (test verified), stu-recitation-mistake (test verified), sit-w54-failed (test verified), sit-w54-single (test verified), ops-fill-released, ops-w48-zero, at-early (test verified), pt-removed-points (test verified), pt-bank-version (test verified), g-withdraw-first, g-wrong-stopped, g-shown-wrong

Unclear, mostly a time limit under load, run again alone: eff-w49-self, eff-endrelease-rows, eff-settle, eff-ready-w49-notcounted, auto-removed-subject, auto-confirms, rul-w2, mk-final-changes, pr-replace, pr-replaced, g-missing-state, g-same-student-together, yr-others-warnings, yr-w-grades

## Already decided

- No effect, no test needed: sub-total-graded, sub-own-unreleased-shown, sub-own-activities-shown, sub-shown-without, ops-fill-released,
  g-wrong-stopped (only the ID in a log line of a case that should not happen), g-same-student-together (results of single subjects have no warnings).
- Six g- breaks are caught only by the new tests: g-group-step, g-group-short, g-group-first, g-refused-saved, g-piece-step, g-piece-short.
- New tests that pass, but whose break did not run against them yet: ops-w48-zero, auto-removed-subject, g-withdraw-first, g-shown-wrong,
  yr-others-warnings. All are in batch 5.

## Next steps

1. Batch 5 (mut-grades-m5.txt, nothing of it has run): the second look at the unclear ones, those five, five of batch 1 whose failing test has no name, and pl-*.
   Run also the new unclear ones above, then what is left of the batches 2 to 4.
2. The runner reads the clean source from the worktree `wt/mut-grades` and writes into copies `mut-grades-lab<n>` of it (with node_modules, without .git).
   Its paths are fixed. `node mut-grades-run.mjs mut-grades-m5.txt mut-grades-r5.jsonl 1,2`; it leaves out what is in the results already.
3. In the copies, setup() of tests/integration/setup/global-setup.ts returns at once when a file .lab-template exists (written after the first setup),
   and teardown() does nothing. This saves much time. Never commit that.
4. At the end: remove this file and scripts/mutation-rules/, and drop the databases alakademia_test_lane_mut_grades_*.
