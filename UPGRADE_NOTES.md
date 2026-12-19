# JurisCraft Pakistan — UPGRADE NOTES

## Batch B — Services, Tools & Practice pages (2026-12-19)

Builds on Batch A (JLSC pages, 2026-12-19). Baseline for alignment: `index.html` public view.

### Files modified (16)
`scripts/public-nav.js`, `vercel.json`, `services.html`, `ai-briefing-compiler.html`, `legal-tools-hub.html`, `legal-calculators.html`, `legal-research.html`, `ict-tools.html`, `quick-references.html`, `workflows.html`, `case-management.html`, `case-management-overview.html`, `drafting.html`, `drafting-overview.html`, `succession.html`, `practice-area.html`

Added: `UPGRADE_NOTES.md`, `batch-b.diff`. Moved/deleted: none.

### What changed, per file
- **scripts/public-nav.js** (shared runtime navbar, mounted on every page)
  - "JurisCraft Law Students Councils" dropdown is now "Law Students Councils" (top-level dropdown, as on index); items "JLSC home", "JLSC Registration", Central Cabinet, Cabinet applications, Cabinet terms.
  - Teams dropdown unchanged: all cabinets (Founder, National-Wide, Province-Wise, Province Chapters, Tehsil Level) + Founders & Co-Founders + Core Teams.
  - Services stays a direct link to `/services.html`.
  - Publications gained "My Teams"; Library gained "Research & Drafting Workflows" and now uses clean `/desk`, `/workflows`.
  - Contact is now a dropdown (Pricing, FAQs, Contact) matching index.
  - Footer year (`.yr`) is now filled document-wide, not only inside the nav.
- **vercel.json** — additive only: new rewrites `/ai-briefing-compiler`, `/case-management-overview`, `/drafting-overview` (their canonicals/links already used clean URLs, which previously had no rewrite). No existing rewrite/redirect/header changed (rewrites 73 → 76).
- **All 14 Batch B pages**
  - Footer unified: © Juris Craft Pakistan + footer links to `/contact`, `/pricing`, `/faqs`, `/privacy`, `/terms`, `/law-students-councils` (existing `jc-footer-note` kept).
  - Relative `styles/…`/`scripts/…` paths made absolute.
  - Internal `.html` links made clean (`/desk`, `/workflows`, `/ai-briefing-compiler`; only the Services nav link keeps `/services.html` by decision).
  - Page-local `<style>` colours moved to design tokens with the old hex as fallback (`--surface`, `--surface-2`, `--border`, `--border-strong`, `--ink`, `--muted`, `--accent`, `--accent-ink`, `--accent-soft`); button radii unified to `var(--radius-sm,8px)`.
- **ai-briefing-compiler.html** — now loads `public-nav.js` (it had no nav at all); canonical made clean.
- **legal-tools-hub.html** — static nav links made absolute/clean (`/`, `/library`, `/legal-research`, `/contact`).
- Tables: none exist on Batch B pages (nothing to wrap). Semantic tints/status colours (warnings, errors, pale highlights) were left as hex on purpose (list in the Batch B reply).

### Not changed
Protected files byte-identical to the original: `scripts/jlsc-registration.js`, `scripts/jlsc-registration-admin.js`, `scripts/jlsc-registration.bundle.js`, `scripts/app-bundle.js`, `index.html`, `google8b5f8c9ab9084128.html`, `syllabus-shell.html`. `sw.js` not bumped (no precached asset changed; `public-nav.js` is runtime-cached and refreshes on the next load). No Supabase migrations touched. `updated-files/` is not in this project.

### Build / test results
- `npm test`: 115 tests, 114 pass, 1 fail — `services-page.test.js` #110 "phase 3: .vercelignore and sw.js header". Pre-existing and unchanged: the project has no `.vercelignore`; the test requires one containing the lines `archive/`, `updated-files/`, `tests/`. Not faked; to fix, add that file at the project root (also check the zip export did not drop dotfiles).
- `npm run build`: NOT completed in the sandbox (no network; `@tiptap/*` and other packages could not be installed). The two generator steps (`build-jlsc-office-pages.mjs`, `enhance-public-pages.mjs`) ran fine.

### Manual steps left
1. `npm ci && npm run build && npm test` locally; confirm protected bundles stay unchanged after the build.
2. Add `.vercelignore` (see above) if you want test #110 green.
3. Deploy; no migrations or Edge Function deploys needed for this batch.

### Next
Batch C: Learning, Courses & Library pages. Batch D: Account, Desk, Admin & remaining public/policy pages.
