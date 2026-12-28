# Firefox: state of the first run (2026-12-28, unfinished)

Firefox 162 (Playwright 1.66.1, `npx playwright install firefox`), 1280 × 720, one worker, all browser test files once in seven groups.
Firefox keeps the Secure cookie on `http://localhost`, so it needs no HTTPS proxy (WebKit does).

**170 tests: 163 passed, 5 failed, 2 skipped** (`books-large.spec.ts`, only Chromium at 360 px). No real fault of the site found so far.

| Failed test | Sort | State |
|---|---|---|
| `ready-results.spec.ts`: the dashboard, the list and its filters | Habit: `innerText` of Firefox leaves out U+200F. `textContent` and a selection have it (tried in both browsers) | Test corrected with `showsMessage()`: every sign from `textContent`, and the lines from `innerText`. Passed again in Firefox. Not yet run in Chromium and WebKit |
| `ready-results.spec.ts`: a change while the page is open | The same | The same |
| `exam-taking.spec.ts`: 50 questions within 5 seconds at 1.6 Mbps | Habit: it needs CDP, which only Chromium has. `webkit` leaves it out with `grepInvert` | A Firefox project must leave it out in the same way |
| `accessibility.spec.ts`: the academic pages with long names | Time: over 30 s in the group. Alone it passed in 29.1 s, very near the limit, while the computer was busy | Probably load, not proved. Measure it on a quiet computer |
| `session.spec.ts`: a page from the memory of the browser | It starts its own Chromium, so it says nothing about Firefox. Passed alone in 3.1 s | Probably load |

## Not done

- Point 4 of the task, the look at the pages. `tests/e2e/firefox-look.ts` is written, but has never run: date, time and number fields with Arabic digits, dialog, reader, download name, upload of 150 MB, tables, PDF of the answers, and what Firefox brings back in forms after a reload. It writes pictures to the folder `SHOTS`, which must exist.
- Point 5, the decision about a small Firefox project in `playwright.config.ts` and `docs/full-check.sh`.

## How to run

`npm ci`, `npm run build`, then with an own port and database:

`E2E_PORT=3223 E2E_DATABASE_URL=<login of .env.example>/alakademia_test_lane_firefox npx playwright test -c playwright.firefox.config.ts <files>`

For the look: the same with `-c playwright.look.config.ts`. Remove both config files, `firefox-look.ts` and this file at the end, if they are not needed.
