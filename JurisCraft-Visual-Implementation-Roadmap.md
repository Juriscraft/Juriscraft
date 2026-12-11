# JurisCraft visual implementation roadmap

**Current status:** Audit consolidation and representative source verification are complete. No CSS/HTML implementation, screenshots, ZIP, SHA-256, or final regression result is evidenced by this documentation-only commit.

## Non-goals

This roadmap does not change backend or database behavior. It does not change authentication, role gates, panel IDs, routes, business rules, access rules, save/load semantics, or the shape of existing data. It does not add invented metadata to pages.

## Phase 0: restore evidence

1. Provide or mount the existing repository at the path used by the six audits, or provide a source ZIP.
2. Record the commit, branch, and file inventory.
3. Locate the existing token files, public shell styles, app shell styles, panel renderers, learning styles, library scripts, and admin/teaching styles.
4. Re-run targeted source inspection only where the consolidated audit identifies a path, selector, function, or panel that needs confirmation.
5. Record exact line references for confirmed findings. Do not reuse a line number from a different revision.

**Exit evidence:** source inventory, commit identifier, and a finding register that marks each claim as confirmed, inferred, or blocked.

## Phase 1: agree the design baseline

1. Compare current tokens across public, authenticated, drafting, library, learning, and admin surfaces.
2. Identify duplicate values for color, typography, spacing, radius, shadow, container width, and breakpoint behavior.
3. Select one shared token layer and document exceptions.
4. Define the shared shell and primitive contracts for navigation, containers, headings, buttons, cards, forms, tables, tabs, dialogs, drawers, and live status regions.
5. Confirm the palette against contrast requirements before replacing colors.

**Exit evidence:** approved token diff, primitive inventory, and a mapping from existing classes/components to shared primitives.

## Phase 2: implement the shared shell

1. Consolidate public header, navigation, container, section-heading, card, CTA, and footer patterns.
2. Consolidate authenticated sidebar, header, breadcrumb/context, panel title, toolbar, and drawer patterns.
3. Preserve destination URLs, hash routing, panel IDs, role visibility, and active-state logic.
4. Replace duplicate inline values only after their layout and state behavior are understood.
5. Add responsive container and spacing rules for 1440px, 768px, and 390px.

**Exit evidence:** source diff, rendered smoke checks, and no-change confirmation for routes and panel IDs.

## Phase 3: apply surface-specific hierarchy

### Workspace

Rebalance metric, urgent-work, hearings, notes, and profile priority. Add clear semantic controls and dynamic status announcements. Rework small-screen grid behavior.

### Drafting and legal tools

Add visible subpanel titles, semantic quick-switch states, responsive field rows, narrow-toolbar behavior, and accessible preview/export/save status. Keep rich functions and data flow intact.

### Library and research

Unify public and authenticated library surfaces. Add semantic tabs and dialogs. Preserve verification, publishing, safe URL, reader, notes, comments, and case-law behavior.

### Courses and learning

Clarify course-versus-track identity. Differentiate modules and units using available data. Fix iframe and poster semantics, syllabus landmarks, direction handling, and mobile TOC behavior.

### Roles, teaching, and administration

Group navigation by task. Align enquiries and role pages with shared patterns. Make Teaching Hub tabs responsive and preserve routing. Add labeled mobile table/form presentations.

**Exit evidence:** page-level screenshots at all target widths and a list of intentionally unchanged business behaviors.

## Phase 4: accessibility hardening

1. Replace non-semantic clickable `div` controls with native controls where behavior permits.
2. Add accessible names to icon-only controls.
3. Add `aria-expanded`/`aria-controls` to expandable navigation and drawers.
4. Implement full tab and dialog patterns.
5. Add labels, captions, scoped table headers, iframe titles, image alternatives, and language/direction markers.
6. Add focus visibility, focus trapping, Escape behavior, and focus restoration.
7. Add concise live announcements for asynchronous status changes.
8. Verify color is not the only status signal.

**Exit evidence:** keyboard test log, accessibility-tree or automated scan output, and a list of known exceptions.

## Phase 5: runtime and responsive regression

Run the same test plan for each affected route and role state:

- 1440px: container alignment, density, card grids, desktop navigation, and unused space.
- 768px: navigation transition, form columns, tables, tabs, modal width, preview visibility, and content context.
- 390px: one-column layout, touch targets, wrapping, drawer focus, mobile toolbar, TOC behavior, table context, and overflow.
- Runtime: console errors, network errors, loading/empty/error states, hash routing, authenticated visibility, save/load, file handling, OCR/AI, export/copy/print, and role CRUD flows where applicable.

Capture before/after screenshots with route, role, viewport, commit, and timestamp. Record failed checks instead of converting them to PASS.

**Exit evidence:** screenshot set, runtime checklist, console/network notes, and accessibility results.

## Phase 6: release package

1. Review the final diff for backend, database, route, panel-ID, and business-logic changes.
2. Run the full regression checklist again from a clean checkout.
3. Create the updated ZIP from the intended source tree.
4. Calculate SHA-256 for the ZIP.
5. Publish the final evidence index with commit, ZIP filename, hash, screenshots, test results, and unresolved issues.

**Release gate:** no file or surface is labeled 100% PASS until source, browser, accessibility, responsive, and regression evidence exists for that surface.

## Priority order

The first implementation wave should address shared shell and token drift, because isolated page fixes will otherwise reproduce inconsistencies. The second wave should address mobile navigation, dense tables/toolbars, and focus semantics. The third wave should refine page-specific hierarchy and content presentation. Runtime and screenshot verification must follow each wave.

## Current completion statement

The six audits are consolidated as source-reported planning input. Design-system approval, page-by-page source verification, visual implementation, browser screenshots, final regression, updated ZIP, and SHA-256 are all pending.


## Finalization update

The linked GitHub repository `Juriscraft/Juriscraft` was cloned to `/home/ubuntu/work/repo-main`. Vercel project `juriscraft` is linked to that repository, and the connected Supabase project is healthy. Representative source verification is complete for tokens, dashboard layout, drafting layout, library tabs, admin controls, public containers, syllabus structure, and private workflow semantics.

The four Markdown deliverables are documentation-only changes. No HTML, CSS, JavaScript, Supabase migration, authentication rule, or business-logic file is changed by this finalization commit. Browser screenshots, authenticated runtime checks, accessibility-tree validation, full regression, ZIP packaging, and SHA-256 remain separate release evidence gates.


## Expanded continuation: structure and navigation phases

The uploaded continuation scope expands this roadmap beyond visual styling. The completed visual batches remain the baseline. The next controlled phases are:

1. **Structure discovery:** maintain `JurisCraft-Complete-Structure-Inventory.md` as the source-backed master inventory of existing pages, panels, IDs, roles, features, and links.
2. **Information architecture:** use `JurisCraft-Information-Architecture-Blueprint.md` to group existing routes without creating duplicate workflows or changing permissions.
3. **Internal linking:** use `JurisCraft-Internal-Linking-Matrix.md` to fix only source-confirmed navigation and to document runtime-dependent relationships.
4. **Navigation foundation:** redesign public navigation, authenticated sidebar groups, mobile drawer behavior, breadcrumbs, and contextual actions while preserving routes and handlers.
5. **Surface redesign:** refine actual content areas across public pages, workspace, drafting, legal research, learning, teaching, and administration in separate checkpoints.
6. **Responsive/accessibility QA:** test 1440px, 768px, and 390px; check overflow, focus, keyboard operation, touch targets, ARIA semantics, and Urdu/RTL rendering.
7. **Final packaging:** produce the implementation change log, final QA report, source ZIP, checksum, screenshots, test results, and unresolved-item register.

No phase may be marked PASS without actual browser evidence. Authenticated runtime checks remain a release blocker for private panels until a valid session is available.

## Added JLSC work

The remote main update adds a separate JLSC Phase 1 surface with local 1440px, 768px and 390px screenshots and source assertions. Treat its local visual evidence as PASS for the delivered page, while hosted deployment/network verification remains BLOCKED until the merged commit is deployed.
