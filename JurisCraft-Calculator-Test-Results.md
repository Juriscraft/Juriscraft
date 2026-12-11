# JurisCraft calculator test results

**Batch:** Legal calculators continuation  
**Date:** 2026-12-11

## Commands and results

- `npm test` — **PASS**, 10 tests, 0 failures. This includes six new legal calculator tests and four existing succession tests.
- `npm run build` — **PASS**, existing generated bundles rebuilt.
- `node --check scripts/features/legal-calculators.js` — **PASS**.
- `node --check scripts/app-main.js` — **PASS**.
- `git diff --check` — **PASS**.
- Vercel JSON parse/static alias assertion — **PASS**; `/legal-calculators` is declared to rewrite to `legal-calculators.html`.
- Local HTTP smoke — **PASS** for `legal-calculators.html`, `legal-tools-hub.html`, `vercel.json`, and the shared module.
- Pure-function smoke — **PASS** for leap-year age, fixed plaint/appeal fee, unsupported court, supplied limitation period, and derived last date.

## Known non-passes and boundaries

A plain Python static server cannot execute Vercel rewrites, so the alias was checked by configuration assertion rather than treated as a static-server failure. Visual Vercel Preview inspection is not claimed because the existing Vercel SSO block remains. Authenticated Supabase save/history and role workflows were not claimed as runtime-passed without controlled fixtures.

No unsupported limitation article, fee schedule, holiday rule, exclusion, extension, disability rule, acknowledgement rule, amendment, or eligibility rule was fabricated.

## Additional tools batch

- `npm test` — **PASS**, 12 tests, 0 failures.
- Date interval boundary — **PASS** for inclusive leap-year interval and reversed-date rejection.
- Calendar offset boundary — **PASS** for positive and negative whole-day offsets.
- Document text utility — **PASS** for word, paragraph, line, character, and estimated-page counts.
- `npm run build`, syntax checks, and `git diff --check` — **PASS**.
