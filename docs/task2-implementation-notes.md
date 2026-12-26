# Task 2 implementation notes

**Status:** Code is committed and pushed as `1efdf7f` on `task2/teams-chapters-page-control`, based on `origin/main` at `326f3c9`. The Task 2 migration was applied to Supabase project `uvldpkeomlzzhivfvkef` on 2026-12-26 after the user requested it. No unrelated database writes were made.

## Schema and payload

The hierarchy needs one nullable additive field: `public.site_teams.parent_team_id uuid`, a self-reference to `site_teams(id)` with `ON DELETE RESTRICT`. A parentless row is a top-level Team. A child row is a chapter and receives a clean route such as `/teams/core-legal-research/lahore-chapter`. Create the top-level `core-*` Team before adding chapters. The Admin UI restricts chapter parents to those top-level Core Teams and prevents moving a Team that already has children.

The Team form sends the existing content fields plus `parent_team_id`:

```json
{
  "name": "Lahore Chapter",
  "slug": "lahore-chapter",
  "title": "Chapter",
  "description": "",
  "sort_order": 50,
  "parent_team_id": "<core-team-uuid>"
}
```

A top-level National, Central, Province, or Core Team uses `parent_team_id: null`. New and edited content follows the existing sequence: content save, `pending_review`, then optional `approved` plus `is_published=true`. The protected `jc_prepublish_gate` and `jtmSave()` remain unchanged. The migration only backfills a missing review status; it marks already-published records approved and unpublished records draft, without replacing populated review states.

Public page controls use a new `public.site_page_sections` table rather than editable HTML. Its fixed page/section allowlist is `my-teams` (`hero`, `directory-heading`) and `law-students-councils` (`hero`). Copy is bounded plain text. Public rendering assigns it through `textContent`. Admin insert/update policies use `private.is_admin()`; public reads return visible sections. The UI role check is for convenience only; RLS remains authoritative.

The migration seeds a separate Central Cabinet row as draft and unpublished. It also seeds the fixed public-page hooks without overwriting later admin edits.

## Supabase audit record

Read-only audit run on 2026-12-26 through the Supabase MCP server, before migration. Project: `uvldpkeomlzzhivfvkef` (`Juriscraft's Project`, `ACTIVE_HEALTHY`, `ap-southeast-1`). [Supabase project dashboard](https://supabase.com/dashboard/project/uvldpkeomlzzhivfvkef). No row contents for Team members were queried.

The `site_teams` query returned nine rows, all published and `approved`:

| Team | Slug | Sort order |
|---|---|---:|
| Founding Team | `founding-team` | 1 |
| National Council and Central Cabinet | `national-council` | 2 |
| Punjab Provincial Council | `punjab-council` | 3 |
| Sindh Provincial Council | `sindh-council` | 4 |
| Khyber Pakhtunkhwa Provincial Council | `khyber-pakhtunkhwa-council` | 5 |
| Balochistan Provincial Council | `balochistan-council` | 6 |
| Islamabad Capital Territory Territorial Council | `islamabad-council` | 7 |
| Gilgit-Baltistan Territorial Council | `gilgit-baltistan-council` | 8 |
| Azad Jammu and Kashmir Territorial Council | `azad-jammu-kashmir-council` | 9 |

There was no separate `central-cabinet` record and no existing `core-*` Team. The live tables already had `review_status`, `reviewed_by`, and `reviewed_at`; `parent_team_id` was not present. They also contained `review_notes` and `constitution_ref` columns.

The existing Team and member policies included admin-write policies guarded by `private.is_admin()`, public-read policies, and restrictive approval gates. The Task 2 migration adds restrictive SELECT guards; it does not replace or broaden existing policies. The `student-photos` bucket query returned `public = false`. Keep it private and use signed URLs.

Audit queries used:

```sql
select id, name, slug, is_published, review_status, sort_order
from public.site_teams
order by sort_order, name
limit 20 offset 0;

select tablename, policyname, permissive, roles, cmd, qual, with_check
from pg_policies
where schemaname = 'public'
  and tablename in ('site_teams', 'site_team_members')
order by tablename, policyname
limit 40 offset 0;

select id, public
from storage.buckets
where id = 'student-photos'
limit 1 offset 0;

select table_name, column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema = 'public'
  and table_name in ('site_teams', 'site_team_members')
order by table_name, ordinal_position
limit 100 offset 0;
```

## UI and Admin changes

The public navigation places National, Central, province and chapter directories under **Teams**. The directory supports root Team tabs, chapter navigation and breadcrumbs. Direct routes use `/teams/:teamSlug` and `/teams/:parentSlug/:chapterSlug`; legacy hashes remain mapped. Founder verification remains red, while Co-Founder and other verified members remain blue.

The noindex `/admin-site-content` page adds an admin-gated Team/chapter editor and a page-copy/visibility editor. The Team editor has no delete action. Page controls expose only the fixed fields and sections above. Saving Team content leaves an accessible success message after the form closes. Public page controls do not expose markup, styles, scripts, selectors, or protected internals.

The `.my-teams-footer` and all ten tracked `jlsc/offices/` files are preserved. No storage policy, `jc_prepublish_gate`, `jtmSave()`, `publishBatch`, case-law/PCL file, or `data/pcl-bulk-daily.json` was changed. Terminology in Task 2 uses **Law Students Council (JLSC)**; it does not use “Associations.”

## QA checklist

### Verified locally

- [x] Focused Task 2 regression tests pass.
- [x] JavaScript syntax checks pass for the changed and new scripts.
- [x] `vercel.json` and `sitemap.xml` parse successfully.
- [x] `jtmSave()` matches `origin/main`; Task 2 tests check the protected function and office-file boundary.
- [x] Full suite: 124/130 passed on Task 2; the isolated `origin/main` baseline at `326f3c9` passed 116/122. Both runs have the same six failures: service-worker cache-version expectation, homepage heading hooks, two JLSC office/Central Cabinet detail-page expectations, statute pagination, and the missing `.vercelignore`.

### Database checks after migration

- [x] Applied migration `task2_team_hierarchy_page_control` to project `uvldpkeomlzzhivfvkef` on 2026-12-26.
- [x] Verified `site_teams.parent_team_id` exists as nullable UUID; the three allowlisted page sections are present and visible.
- [x] Verified the separate Central Cabinet row is `draft` and unpublished; the nine existing published/approved Team rows and nine published/approved member rows remain unchanged.
- [x] Verified all five Task 2 RLS policies exist and `student-photos` remains `public = false`.

### Browser and workflow checks still pending

- [ ] Create a separate Central Cabinet, populate National and Province Team details, publish through the review flow, then reload the Admin page and public directory to confirm persistence.
- [ ] Create a top-level `core-*` Team, add a chapter beneath it, reload, and verify the parent/child route and breadcrumb. Confirm duplicate slugs and non-Core parents are rejected.
- [ ] Open `/teams/:teamSlug` and `/teams/:parentSlug/:chapterSlug` directly in a fresh browser session; check published and unpublished routes.
- [ ] Confirm Founder badge is red and Co-Founder/member badges are blue on the public page.
- [ ] Edit visible copy, hide and restore each allowed section, and verify persistence after reload. Enter markup-like text and confirm it displays literally.
- [ ] Test anonymous reads and non-admin writes against the applied RLS policies. Confirm existing signed-URL photo access still works.
- [ ] Check the Admin and public Teams pages at 320px and 375px widths, with keyboard navigation and visible focus.
- [ ] Check browser console and network requests for zero errors on the Admin page, `/my-teams`, `/teams/:teamSlug`, `/teams/:parentSlug/:chapterSlug`, and `/law-students-councils`.

The migration applied successfully and passed the structural checks above. Browser-driven creation, reload persistence, runtime authorization, mobile layout and zero-console-error checks remain unverified. A build was not run because the project build can regenerate bundles and office-page outputs.
