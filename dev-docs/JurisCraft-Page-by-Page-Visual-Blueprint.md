# JurisCraft page-by-page visual blueprint

**Status:** Planning blueprint based on the six returned audit summaries and representative source verification. Page-specific browser rendering, selectors outside the anchors listed below, and runtime states remain unverified.

## How to use this blueprint

Each page should be implemented with the shared shell, container, heading, action, status, and responsive rules. Preserve existing routes, panel IDs, role gates, API behavior, and data fields. Where a recommendation mentions metadata or status, render it only when the existing data flow supplies it.

## Public website

### `index.html`

Use the shared public shell and make the primary entry action visually distinct from supporting links. If the file also contains authenticated or workspace markup, verify inactive regions are not exposed to assistive technology. Review navigation duplication and inline styling before editing.

**Responsive checks:** header, navigation, hero/content alignment, CTA wrapping, and any public/authenticated visibility at 1440px, 768px, and 390px.

### `about.html` and `services.html`

Use the same public container, section heading, card, and CTA patterns. Keep service descriptions readable and avoid repeated filled buttons where one clear action is enough.

**Responsive checks:** section spacing, card stacking, heading wraps, and mobile navigation.

### `courses.html`

Make the distinction between course and track explicit while preserving the reported track-based routing. Use a consistent card grid and one primary action per card.

**Responsive checks:** catalog grid, card height variation, action wrapping, loading/empty states, and mobile navigation.

### `library.html`, `publication.html`, `articles.html`, `blog.html`, `events.html`, and `notices.html`

Use one listing shell with consistent max width, heading hierarchy, metadata, card surfaces, and action placement. Publication titles should be headings. Covers need either meaningful alternative text or an explicit decorative treatment.

**Responsive checks:** list/card transformation, long titles, metadata density, image behavior, and dynamic status announcements.

### `contact.html`, `pricing.html`, and `faqs.html`

Keep forms labeled and keep action hierarchy consistent with the public shell. Preserve native `details`/`summary` behavior where already used for FAQs.

**Responsive checks:** form labels, field widths, pricing card stacking, FAQ keyboard behavior, and focus visibility.

### `privacy.html` and `terms.html`

Use the reading container and a stable legal-text hierarchy. Keep the footer and navigation consistent with other public pages.

**Responsive checks:** reading width, heading wrapping, links, and footer behavior.

## Workspace dashboard

### App overview in `index.html`

Present greeting, metric summary, urgent work, hearings, notes, and profile in a clear priority order. Give metrics a shared base card but distinguish operational urgency through labels and status treatment. Consider moving secondary profile context out of the most prominent operational row if the existing information architecture allows it.

**Reported source points to verify:** `setPanel()`, dashboard grid rules, identity control, notification control, theme control, sidebar group toggles, and dynamic loading/error regions.

**Responsive checks:** avoid a two-column metric grid at 390px, verify tablet header context, confirm drawer semantics and focus return.

## Drafting and legal tools

### `drafting.html`

Show the drafting workspace purpose, current step, primary next action, and preview affordance. Do not change save/load or AI/file behavior.

### `legal-tools-hub.html`, `workflows.html`, `desk.html`, and `ict-tools.html`

Bring standalone tools into the shared token and shell language. Keep consent, ownership, no-legal-advice messaging, and live result regions visible and readable.

### `succession.html`

Group related inputs with fieldsets and legends. Give results a clear heading and preserve the legal-review disclaimer.

### Authenticated drafting panels in `index.html`

Give Court Drafting, Applications, and Moot Memorial visible titles. Use a semantic quick-switch with an obvious active state. At small widths, wrap or stack controls instead of allowing silent horizontal overflow.

**Reported source points to verify:** `app-bundle.js`, panel IDs, rich-text toolbar, editable preview, export/copy/print controls, and responsive CSS rules.

**Responsive checks:** toolbar reduction without command loss, field-row stacking, preview visibility at 768px, touch-target size, keyboard operation, and accessible save/export status.

## Legal library and research

### `legal-research.html`

Use one research shell with a clear search control, result status, results region, glossary or supporting content, and disclaimer. Keep public max width consistent with related public pages.

### `quick-references.html`

Make search and reference actions readable on small screens. Avoid a mobile toolbar that clips or hides essential controls.

### `library.html` library landing

Add hierarchy to the reported sparse landing surface using only existing destinations and content. Avoid inventing metadata.

### Authenticated Library panel

Use a concise scope line, primary search area, result region, reader entry, and supporting tools. Implement semantic tabs for Read & Search, Case Citation Tables, and Pakistan Case Law.

### Reader and Pakistan Case Law overlays

Use labeled dialogs with focus management, named close controls, accessible citation actions, and clear unverified-save language where that data state exists.

**Reported source points to verify:** `scripts/legal-library.js`, `scripts/pcl-case-law.js`, generated inputs, modal markup, result row styles, citation table headers, and mobile table behavior.

## Courses and learning

### `courses.html`

Clarify course identity versus track destination. Use a consistent grid and action label.

### `course-detail.html` and `course-track.html`

Surface only existing course and track data. Separate overview, curriculum, access state, and next action.

### `module-detail.html`

Differentiate modules and units with visible labels and counts where data exists. Avoid repeated generic cards that make progress or status unclear.

### `lecture.html` and `quiz.html`

Give embedded content a meaningful title. Expose availability, progress, and next action through descriptive regions rather than relying only on an iframe or a simple gate card.

### `training.html` and `syllabus-.html`

Use one main landmark, consistent tokens, valid tab/TOC semantics, and explicit language/direction wrappers for Urdu content. Prefer a mobile disclosure pattern for long TOCs.

**Reported source points to verify:** `scripts/public-course-*.js`, `info-page.css`, iframe markup, poster images, syllabus variants, and access-state rendering.

## Roles, teaching, and administration

### `admin-enquiries.html`

Bring the page into the shared admin shell. Group table content and preserve row meaning on mobile. Use a clear heading and status treatment.

### `member-settings.html` and `lawyer-profile.html`

Use responsive form primitives, visible labels, predictable grouping, and consistent save/status feedback. Preserve role and ownership logic.

### `community.html`

Retain consent, validation, empty states, and live regions while aligning spacing, headings, and controls with the shared shell.

### Teaching Hub

Group the reported nine tabs into task-oriented sections or a responsive overflow pattern. Keep existing routing values and active state. At 390px, make the current section and next action obvious.

### Administration panels in `index.html`

Separate high-frequency verification/activity from secondary configuration. Keep authentication gates and role visibility unchanged. Use reusable responsive form and table classes.

**Reported source points to verify:** `initPanels`, `setPanel`, `renderPanel`, `scripts/apptemplates-admin.js`, role-specific panels, and inline grid templates.

## Cross-page validation matrix

| Surface | 1440px | 768px | 390px | Evidence required |
|---|---|---|---|---|
| Public shell | Container and nav alignment | Menu transition | Compact menu and focus | Screenshots, keyboard pass |
| Workspace | Grid density and unused space | Header and drawer | One-column cards | Authenticated render |
| Drafting | Step hierarchy | Preview and fields | Toolbar and fields | Save/load/export checks |
| Library | Results and reader | Table/modal layout | Search and table context | Dialog and keyboard checks |
| Learning | Catalog and syllabus width | TOC and embedded content | Navigation and TOC | Access-state checks |
| Admin/Teaching | Navigation grouping | Forms and tabs | Table/form labeling | Role-by-role checks |

All matrix cells are pending. No browser result was supplied by the prior audits.


## Source-verified anchors added during finalization

The repository is now available at `/home/ubuntu/work/repo-main`, and representative page anchors were checked.

- Workspace dashboard: `styles/main/03-dashboard-cases.css:2-17` confirms the four-stat grid, two-column desktop dashboard, and 980px collapse. `styles/main/02-marketing-auth.css:109-154` confirms the fixed 240px sidebar, toolbar, and 1180px content cap.
- Drafting: `styles/main/05-ai-studio-drafting.css:31-42,106-112` confirms nowrap step tabs, a two-column studio layout, and the 1020px collapse. `scripts/app-main.js:1493-1508` confirms the panel's saved-session and Preview controls.
- Library: `scripts/app-main.js:1881-1918` confirms three library tabs, inline result/search styling, and the emoji-labelled Pakistan Case Law tab.
- Administration: `scripts/app-main.js:1938-1950` confirms ten Site Settings tabs. `scripts/app-main.js:2271-2294` confirms the admin quick-access grid and inline panel-routing anchors.
- Public and learning: `styles/info-page.css:48-54,80-89,116-119` confirms a separate 760px public shell and publication/course card rules. `syllabus-shell.html:8-27` confirms the separate 1100px syllabus container, inline visibility styles, and tab-like buttons.
- Private legal tools: `workflows.html:6-16` confirms a separate 1080px container, two-column form row, mobile collapse at 680px, and stronger source-level status semantics.

These anchors improve source confidence for the blueprint. They do not replace the blocked browser and runtime checks in the validation matrix.

## Law Students Councils

The new JLSC page should remain a public governance and legal-education surface, not an authenticated platform-role surface. Keep the hierarchy, cabinet designations, scoped selectors, society links and read-only document cards visually distinct. Do not present unapproved council records, membership actions, private complaints, finance controls or certificates as active functionality until their data layer and access policies are reviewed.
