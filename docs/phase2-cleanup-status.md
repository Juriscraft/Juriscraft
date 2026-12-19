# Phase 2 cleanup status

## Done in this pass
- `services.html` redesigned: hero, live search, category chips, four titled grid sections, uppercase pill badges on their own line, 2-line descriptions, bottom-aligned `Open →` CTA. Styles live in `styles/services-page.css`.
- The self-referencing "Services in Practice" row (`slug = services`, route `/services.html`) is filtered out on the client. The DB row is untouched.
- Only rows with `is_published = true` are fetched (the table has no `is_active` column; `is_published` is the equivalent). Sections with no visible cards are not rendered or are hidden while filtering.
- `scripts/practice-areas-data.js` and `scripts/syllabus-router-patch.js` moved to `archive/legacy-scripts/` (no references found anywhere).
- `sw.js` cache version bumped to `jc-v9-services-ui`.

## `updated-files/index.html` (legacy / duplicate)
- Not a copy of the live root `index.html`: the two files **differ**, and the folder also holds a stale `styles/jc-global.css`.
- It is not linked, not in `sitemap.xml`, and not part of the build. It must **not** be merged over the live root `index.html` (`#site-hero` and `#updates` are protected).
- Left in place for now; delete after the owner confirms nothing in it is still wanted.

## Checklist before any future JLSC / domain folder move
1. Never touch the protected files: `scripts/jlsc-registration.js`, `jlsc-registration-admin.js`, `jlsc-registration.bundle.js`, `app-bundle.js`, `google8b5f8c9ab9084128.html`, `syllabus-shell.html`, applied migrations.
2. Search the whole repo for the old path (HTML, JS, `sw.js`, `vercel.json`, `sitemap.xml`, tests, `build.mjs`).
3. Keep the old URL returning 200 or add a single-hop 301 in `vercel.json` (no chains).
4. Update `sitemap.xml`, canonical tags and the service worker precache list.
5. Bump `CACHE_VERSION` in `sw.js`.
6. Run `npm run build` and `npm test`, then confirm HTTP 200 on every affected live URL.

## Not done in this pass
Broader SEO/sitemap/robots/vercel audit across all public pages (the earlier 5-part brief) was not covered here.

## Phase 3 note
- `robots.txt` merged: the existing blocks (`/api/`, `/dev-docs/`, `/qa/`) are kept and `/archive/`, `/updated-files/`, `/tests/`, `/docs/` are added. The `Sitemap:` line is unchanged.
- `.vercelignore` added at the repo root (`archive/`, `updated-files/`, `tests/`) so those folders are not deployed. `docs/` is blocked in robots.txt only, not excluded from deployment.
- No live HTML, JS, CSS, JSON or service-worker file references `archive/`, `updated-files/`, `tests/` or `docs/`. The only `/docs/` strings are external Supabase/MDN links inside bundled comments.
- `sitemap.xml` (48 URLs, clean-URL form) lists `/services` and none of the excluded folders. `/services` is rewritten to `services.html` and matches that page's canonical.
- `vercel.json`: added a `headers` entry for `/sw.js` (`Cache-Control: public, max-age=0, must-revalidate`, `Service-Worker-Allowed: /`). Rewrites (73) and redirects (9) are unchanged.

### Manual Search Console steps (cannot be done from the repo)
1. In Google Search Console, submit `https://juriscraftpakistan.com/sitemap.xml` again after deploy.
2. Use URL Inspection on `/services` and request indexing.
3. If any `/archive/`, `/updated-files/`, `/tests/` or `/docs/` URL was already indexed, use Removals > New request > Temporarily remove URL (about 6 months). Because the folders now return 404 after deploy, they will drop out permanently on recrawl. robots.txt alone does not remove indexed URLs.
4. Check Pages > Indexing for "Blocked by robots.txt" or "Not found (404)" entries and confirm only legacy URLs appear.
5. Watch for `/services.html` showing as a duplicate. It is served directly while the canonical is `/services`; this is normally handled by the canonical tag.

### Open items noticed, not changed
- `/my-teams` is in the sitemap and is `index,follow`. If it is a members-only page, consider `noindex` and removal from the sitemap.

## Feedback / Survey page merge
- `feedback.html` updated to the audited version (accurate wording: the form opens a prefilled email draft, nothing is stored; `aria-describedby`/`aria-atomic` on the status region; live validation).
- New `styles/feedback-page.css` (scoped polish, focus-visible styles) and `tests/feedback-page.test.js`.
- `/feedback.html` added to `sitemap.xml` (canonical is the `.html` URL; there is no rewrite for it).
- `sw.js` cache version is now `jc-v10-feedback-ui`.
- The page uses the JLSC shell (same as `jlsc-registration.html` and `law-students-councils.html`). Only `teaching-overview.html` links to it today.

## Phase A — Courses public UI
- `courses.html`, `course-track.html`, `scripts/public-course-catalog.js` rebuilt; new `styles/courses-page.css` (same tokens as `index.html`: `--accent`, `--border`, `--radius`, DM Sans / Source Serif 4).
- Track tabs (All, LAT, GAT, Judiciary, Bar Vocational, LL.B., LLM, PhD Law, Webinars) show only when a track has published rows; URL hashes `#lat`, `#llb`, `#llb-sem-3`, `#webinars`.
- `course-track.html` sets a per-track canonical/title/description in JS and redirects to `/courses` when `?track=` is missing or unknown. `sitemap.xml` now lists `/course-track?track=` for lat, gat, llb, llm, phd-law (not the bare `/course-track`).
- Display-only fixes via `DISPLAY_FIXES` (`English grammer` becomes `English Grammar`); database rows untouched.
- `sw.js` cache: `jc-v10-courses-ui`.

## Phase B0 — live `public.courses` findings (read-only)
- `track` enum `track_type`: llb_course, judiciary_prep, lat, gat, llm, phd_law. **No `bar_vocational`**, so that track can never have rows until the enum is extended.
- `status` enum `content_status`: draft, published, archived (archive already supported).
- `format` check: course, training, webinar, workshop, seminar.
- No `course_category` column and no semester check constraint (semester_number is free integer).
- Data: 66 rows; 62 LL.B. (sem 1-10), 1 each for LAT, GAT, LLM, PhD (published), 1 Judiciary (draft).
- RLS on (not forced). SELECT: `status = 'published'` or `private.jc_can_manage_course(id)`. INSERT/UPDATE/DELETE: admin, own-row verified teacher, or staff/coordinator/moderator with `jc_staff_can('courses','edit')`.
- Hard delete cascades to modules, quizzes, enrolments, fees, assignments, reviews and more; certificates, batches, payment requests block it. A delete guard is needed.
- Grants: `anon` holds INSERT/UPDATE/DELETE/TRUNCATE at table level (RLS blocks row writes, but TRUNCATE is not covered by RLS); recommend revoking write/TRUNCATE from `anon`.
