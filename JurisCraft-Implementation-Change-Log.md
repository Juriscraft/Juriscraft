# JurisCraft implementation change log

## Baseline

The completed audit and visual baseline was `1cc0e69d34b5d613e0a926dc56fae55aa256853f`. The structure-discovery rollback tag is `structure-discovery-baseline-20261210`. No Supabase, backend, authentication, role, payment, course-access, quiz, or scoring files were changed.

## Visual batches already implemented

Batch 1 added `styles/jc-global.css`, loaded after the existing page styles on 43 HTML pages. It established shared tokens, typography, containers, buttons, cards, forms, tables, badges, tabs, accordions, alerts, loading states, empty states, focus treatment, and responsive rules.

Batch 2 added `styles/jc-surface-polish.css`, loaded after the global layer. It refined the app sidebar, toolbar, workspace cards and tables, drafting surfaces, learning/teaching cards, and administration/settings panels. Batch evidence is stored in the two batch result documents and screenshot directories.

## Structure-discovery batch in progress

The current source-only batch added:

- `JurisCraft-Complete-Structure-Inventory.md`
- `JurisCraft-Information-Architecture-Blueprint.md`
- `JurisCraft-Internal-Linking-Matrix.md`
- `JurisCraft-Structure-Discovery-Checkpoint.txt`

These documents are generated from current HTML, JavaScript, CSS, `vercel.json`, and existing source titles/IDs. They do not add routes, pages, relationships, or permissions.

## Next controlled implementation batches

The next implementation checkpoint should address structure and navigation presentation only after the matrix is reviewed: public navigation and breadcrumbs, app-shell grouping and mobile drawer, contextual links for source-confirmed relationships, then surface batches for public pages, workspace/drafting, library/research, learning/teaching, and administration.

Every batch must create a new rollback checkpoint, list exact files, define acceptance criteria, run tests, inspect screenshots at 1440px, 768px, and 390px, and record blocked items. Authenticated panels require a browser session with valid access before they can be marked visually verified.


## Certificate verification batch — 2026-12-11

Rollback checkpoint: `JurisCraft-Certificate-Verification-Checkpoint.txt`, starting at `c0c55e5c2ecb7444453649aa4bbdbc79b4b2123d`.

The existing `v-verify` view now provides a public no-login unique verification ID form. QR links using `#verify/<token>` are preserved. A `/verify` rewrite points to the central `index.html` shell, and `/verify?id=<token>` opens the same verifier. The frontend continues to call only the existing `verify_student_id` and `verify_certificate` SECURITY DEFINER RPCs. Successful student ID results show the existing returned `name` as “Name on ID card”. No schema, record, RLS, RPC, storage, authentication, role, payment, course-access, quiz, scoring, or backend behavior was changed.

Changed source files: `index.html`, `scripts/app-main.js`, `vercel.json`; generated output: `scripts/app-bundle.js`; documentation: this log, `JurisCraft-Certificate-Verification-Change-Report.md`, `JurisCraft-Certificate-Verification-Checkpoint.txt`, and `JurisCraft-Final-QA-Report.md`.

Automated evidence: `npm test` passed 4/4; `npm run build` returned `Juriscraft bundles built`; `node --check scripts/app-main.js` passed; `git diff --check` passed. Browser preview and responsive screenshots were blocked by the forwarded sandbox returning “This page is currently unavailable”.

## JLSC Phase 5 architecture brief — public resource

Added a public, download-ready Phase 5 architecture and status brief to the existing JLSC page.

Changed source files: `law-students-councils.html` (new `#architecture-brief` section and one hero link), `styles/jls-councils.css` (resource-panel styles and anchor offset), `sw.js` (`CACHE_VERSION` `jc-v5` → `jc-v6`). New assets: `resources/JLSC-Phase-5-Architecture-and-Status.pdf`, `resources/JLSC-Phase-5-Architecture-and-Status.pptx`, responsive screenshots under `qa/jlsc/`. Documentation: `JurisCraft-JLSC-Phase-5-Architecture-Brief-Report.md` and this entry.

No schema, migration, Edge Function, RLS policy, grant, role, course, payment, certificate or quiz behavior changed. No Supabase write or deployment was performed.

Automated evidence: `npm test` passed 19/19; `npm run build` returned `Juriscraft bundles built`; `node --check scripts/jls-councils.js` passed; `git diff --check` passed. Browser evidence: local static server returned 200 for the page and both resources; headless Chromium captures at 1440 px, 768 px and 390 px; no horizontal overflow at 390 px.
