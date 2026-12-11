# JurisCraft complete visual audit

JurisCraft has a strong data-bearing foundation and a reusable token layer, but the product currently presents several visual systems instead of one professional SaaS experience. The highest-impact gaps are inconsistent public shells, dense mobile navigation, flat dashboard hierarchy, incomplete accessible state semantics, and disconnected course, research, administration and standalone-tool surfaces.

## Scope inspected

The audit covered the root application shell in `index.html`, public pages, standalone legal tools, course and syllabus pages, the SPA panel dispatch in `scripts/app-main.js`, generated drafting and teaching panels, shared CSS under `styles/`, public renderers, navigation scripts, and role-specific administration surfaces. The six source audit areas were public website, workspace dashboard, drafting/legal tools, legal library/research, courses/learning, and roles/teaching/administration.

## Cross-product strengths

The application preserves real Supabase data and does not depend on seeded presentation records. Public renderers escape dynamic text and expose loading, empty and error states. The authenticated shell uses hash routing, panel allow-listing and role-based sidebar visibility. Shared tokens already define surfaces, borders, focus outlines, buttons, badges, forms, tables and modal foundations. Course rendering preserves the Course → Module → Unit → Lecture hierarchy. Backend inspection found RLS enabled on inspected public tables, service credentials absent from browser code, and the inspected Edge Functions protected according to their intended contracts.

## Findings by product area

| Area | Main visual finding | Highest-risk responsive issue | Accessibility finding | Status |
|---|---|---|---|---|
| Public website | Standalone pages use a narrow 760px shell while publication pages use wider overrides and page-level styles. | Long wrapped navigation can dominate a 390px viewport; 768px sits just above the old 760px breakpoint. | Dropdown triggers are duplicated links/spans and injected buttons with weak menu association. | PARTIALLY IMPLEMENTED |
| Workspace | Overview has sound structure but equal-weight metrics, activity and identity content flatten priorities. | Stat cards remain two columns at 390px and toolbar priority is not explicit. | Drawer, user menu, notification and theme controls lacked complete state semantics. | PARTIALLY IMPLEMENTED |
| Drafting and tools | Drafting is dense and visually separate from public legal tools; generated controls rely on inline layouts. | Inline two- and three-column fields can remain cramped at 390px. | Generated selects, contenteditable preview and rich-text toolbar need explicit names and states. | NOT IMPLEMENTED |
| Legal library | Legal research, quick references and library landing pages use different palettes and widths. | Global mobile search hiding can remove important library controls below 480px. | Reader/PCL overlays lack dialog semantics and focus management. | NOT IMPLEMENTED |
| Courses and learning | Course catalog is under-hierarchized and syllabus pages use a conflicting visual language. | Navigation and syllabus tables become tall or horizontally dependent on mobile. | Lecture iframe title, poster alt strategy, table headers and Urdu direction need fixes. | NOT IMPLEMENTED |
| Roles, teaching and administration | Admin enquiries and community surfaces look detached from the SPA; teaching tabs are dense. | Seven-column enquiries table and fixed form grids risk overflow. | Permission matrices, enquiry status controls and dynamic values need stronger semantics and escaping. | NOT IMPLEMENTED |

## Completed first visual batch

The first implementation batch introduced shared content-width and page-padding tokens, improved public card surfaces for light and dark themes, added public section/action primitives, adjusted public navigation for tablet and mobile widths, improved dashboard metric and activity hierarchy, added a bounded mobile table treatment, associated public dropdown toggles with menus, and added drawer/menu ARIA state synchronization. Existing routes, panel IDs, data queries, authentication, permission checks and handlers were preserved.

## Remaining issues

The browser-based authenticated dashboard and role flows remain blocked because controlled test accounts were not available. Drafting save/load, file upload, export, course access, payment gates, quiz behavior, administration CRUD and live Supabase error states therefore require a controlled QA session. Several generated controls still need semantic labels and the standalone legal-library, learning and administration surfaces need the next implementation batches.

## Required next implementation batches

1. Complete app shell and public navigation semantics.
2. Apply shared component classes to public research, library, course and syllabus pages.
3. Refine dashboard, drafting, library and modal states.
4. Refactor teaching/admin tables and responsive forms without changing handlers.
5. Add browser screenshots and authenticated regression evidence.

## Evidence and status rules

Source findings are based on repository inspection. The technical checks in the implementation report are PASS. Browser screenshot, authenticated runtime, keyboard, screen-reader, console and network checks remain BLOCKED unless run with the required browser and controlled accounts. No finding is reported as fixed solely because a document was written.
