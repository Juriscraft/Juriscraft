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
