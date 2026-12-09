# JurisCraft changed-file report

## Batch 1: global visual layer

### New files

- `styles/jc-global.css` — shared presentation tokens and component primitives.
- `JurisCraft-Redesign-Batch-0-Checkpoint.txt` — starting branch, commit, and rollback tag.
- `JurisCraft-Batch-1-Implementation-Results.md` — evidence and verification record.
- `evidence/batch-1/screenshots/` — before/after responsive screenshots and SHA-256 lists.

### HTML files with stylesheet wiring

The following 43 standalone pages received one late-loaded `<link rel="stylesheet" href="/styles/jc-global.css">` tag. No markup, routes, handlers, IDs, or page copy was changed.

`about.html`, `admin-enquiries.html`, `articles.html`, `blog.html`, `case-management.html`, `community.html`, `contact.html`, `course-detail.html`, `course-track.html`, `courses.html`, `desk.html`, `drafting.html`, `events.html`, `faqs.html`, `ict-tools.html`, `index.html`, `lawyer-profile.html`, `lecture.html`, `legal-research.html`, `legal-tools-hub.html`, `library.html`, `member-settings.html`, `module-detail.html`, `notices.html`, `offline.html`, `practice-area.html`, `pricing.html`, `privacy.html`, `publication.html`, `quick-references.html`, `quiz.html`, `services.html`, `succession.html`, `syllabus-adsj.html`, `syllabus-civil-judge.html`, `syllabus-gat.html`, `syllabus-lat.html`, `syllabus-llb.html`, `syllabus-llm.html`, `syllabus-overview.html`, `terms.html`, `training.html`, and `workflows.html`.

`syllabus-shell.html` is an included fragment rather than a standalone document. It is covered by the stylesheet loaded in `index.html`. `google8b5f8c9ab9084128.html` was intentionally left unchanged.

## Protected areas

No Supabase schema, data, migration, RLS, RPC, storage, Edge Function, authentication, role or verification rule, payment or course-access logic, quiz security, scoring, or existing business logic was modified.

## Verification commands

- `npm test` — 4 passed, 0 failed.
- `npm run build` — completed with `Juriscraft bundles built`.
- `git diff --check` — to be run again before the final release commit.
- Local HTTP preview — `python3 -m http.server 4173 --bind 127.0.0.1`.
- Responsive screenshots — Chromium headless at 1440×900, 768×1024, and 390×844.

## Rollback

Reset the source tree to tag `redesign-baseline-20261210` or commit `0b0973bfac381567eb9ac06d1fdca480d82c87aa` before the redesign batches. The tag points to the clean pre-redesign documentation commit.
