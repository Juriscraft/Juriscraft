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


## Priority implementation checkpoint — 2026-12-10

The controlled branch `priority/student-credentials-auth-nav-20261210` adds an explicit same-origin `emailRedirectTo` for email signup confirmation and adds Pricing and FAQs to the existing public navigation templates. It rebuilds the checked-in `scripts/app-bundle.js` and preserves the existing Supabase auth calls, verification RPCs, RLS, storage, role, course, payment, certificate, and Student ID contracts.

The connected backend audit confirmed existing uniqueness for Student ID numbers, Student ID verification tokens, certificate numbers, and certificate verification tokens. No migration or production data change was made. The public `#verify/<token>` route remains RPC-only and minimum-field by design.

Evidence: `npm ci`, `npm run build`, `npm test` with 4 passing tests, `node --check scripts/app-main.js`, and focused static assertions passed. Vercel Preview deployment `dpl_C2h7BoqoxJmEgjQ6xX5Mpo3v8Gxm` was created from commit `7cd8a743117a1279bd06a4e68b7b4789bae69e3b`. Authenticated workflow evidence remains blocked without real sessions.
