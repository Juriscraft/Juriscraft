# Homepage restructure + Homepage & Visual Manager (2026-12-18)

## Run first (Supabase SQL Editor)
`supabase/migrations/20261218090000_homepage_sections_manager.sql` - additive, idempotent. Creates
`public.homepage_sections` (public read, admin-only write via `private.is_admin()`) and seeds the blueprint.
Until it is run, the homepage uses built-in defaults (same order); saving in the admin tab shows a clear "run the migration" message.

## Public homepage (index.html)
Hero > 3 audience cards > "What the Workspace Holds" bento (6 cards, AI card has a status badge) >
AI Legal Research spotlight > Library quick search > Unified Updates Hub (tabs) > bottom CTA > footer.
The old photo gallery is kept but OFF by default (toggle it in the manager).

## Admin: Site Settings -> "11 Homepage & Visual Manager"
Hero badge/headline/subheadline/2 CTAs, SEO title + meta description, AI badge text, and per-section Visible + order.
Its own Save button writes to `homepage_sections`; the other Site Settings tabs are unaffected.

## Auto-hide rule
Updates Hub tabs with 0 published items are hidden; all 4 empty -> whole section hidden. No placeholder text anywhere.
Only rows with `published_at` set are counted (drafts never leak onto the homepage).

## Also changed
- `legal-research.html`: supports `?q=` and `?jurisdiction=Federal|provincial|<province>` (used by the quick-search links).
- `sw.js`: cache bumped to jc-v7; new `scripts/homepage-manager.js` precached.
- `scripts/app-main.js` AND the committed `scripts/app-bundle.js` carry the same 7 small hook edits (esbuild could not be run here; `npm run build` regenerates the bundle from app-main.js).
- Tests: `tests/homepage-manager.test.js` (8 tests).
