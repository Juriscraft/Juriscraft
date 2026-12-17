# JurisCraft complete structure inventory

This inventory is generated from the current repository source. It records source-confirmed pages and identifiers, then marks access and relationships that still require authenticated runtime verification. It does not create routes or infer backend behavior.

## Source counts

The root contains **45 HTML documents**, including the main shell and syllabus fragments. The main shell contains **344 static DOM IDs**. JavaScript contains **474 conservative panel-like identifiers** extracted from literal `id`/`panelId` assignments. `index.html` is the central shell; `syllabus-shell.html` is a fragment rather than a standalone document.

## Page inventory

| Page | Current URL or panel | Parent section | Access classification | Main purpose / source headings | Existing features and related links |
|---|---|---|---|---|---|
| `about.html` | `about.html` | Public website | Public page unless existing route/auth logic states otherwise | A disciplined workspace for the practice, research and teaching of law.; What guides the build | 1 DOM IDs; 25 local navigation hrefs; scripts: /scripts/nav-dropdown.js, /scripts/jc-nav-areas.js. Related: /, /about, /services, /case-management |
| `admin-enquiries.html` | `admin-enquiries.html` | Administration & account | Private or role-restricted; exact checks remain in existing handlers/RLS | Practice Area Enquiries | 8 DOM IDs; 2 local navigation hrefs. Related: /, /services |
| `articles.html` | `articles.html` | Legal library & research | Public page unless existing route/auth logic states otherwise | Writing, held to the same standard as the casework. | 2 DOM IDs; 26 local navigation hrefs; scripts: /scripts/nav-dropdown.js, /scripts/jc-nav-areas.js. Related: /, /about, /services, /case-management |
| `blog.html` | `blog.html` | Legal library & research | Public page unless existing route/auth logic states otherwise | Shorter reads — opinion, commentary, practice notes. | 2 DOM IDs; 26 local navigation hrefs; scripts: /scripts/nav-dropdown.js, /scripts/jc-nav-areas.js. Related: /, /about, /services, /case-management |
| `case-management.html` | `case-management.html` | Workspace & drafting | Private or role-restricted; exact checks remain in existing handlers/RLS | Case Management & Litigation Support | 1 DOM IDs; 25 local navigation hrefs; scripts: /scripts/nav-dropdown.js, /scripts/jc-nav-areas.js. Related: /, /about, /services, /case-management |
| `community.html` | `community.html` | Public website | Public page unless existing route/auth logic states otherwise | Connect around better legal practice.; Public lawyer directory; JurisCraft Digest | 15 DOM IDs; 7 local navigation hrefs; 3 hash anchors; scripts: /scripts/public-tools-visibility.js, scripts/jc-supabase.js. Related: index.html, #directory, #digest, #suggest |
| `contact.html` | `contact.html` | Public website | Public page unless existing route/auth logic states otherwise | Get in touch | 42 local navigation hrefs; scripts: /scripts/nav-dropdown.js, /scripts/public-tools-visibility.js. Related: /, /about, /services, /case-management |
| `course-detail.html` | `course-detail.html` | Learning & teaching | Public browse or signed-in learning role; exact access remains source-controlled | Course | 5 DOM IDs; 27 local navigation hrefs; scripts: /scripts/nav-dropdown.js, /scripts/public-tools-visibility.js. Related: /, /about, /services, /case-management |
| `course-track.html` | `course-track.html` | Learning & teaching | Public browse or signed-in learning role; exact access remains source-controlled | Course track | 4 DOM IDs; 25 local navigation hrefs; scripts: /scripts/nav-dropdown.js, /scripts/public-tools-visibility.js. Related: /, /about, /services, /case-management |
| `courses.html` | `courses.html` | Learning & teaching | Public browse or signed-in learning role; exact access remains source-controlled | Courses | 1 DOM IDs; 54 local navigation hrefs; scripts: /scripts/public-tools-visibility.js, /scripts/public-course-catalog.js. Related: /, /about, /services, /case-management |
| `desk.html` | `desk.html` | Workspace & drafting | Private or role-restricted; exact checks remain in existing handlers/RLS | My Matter Desk; Case activity; Linked work | 6 DOM IDs; 2 local navigation hrefs; scripts: /scripts/public-tools-visibility.js, scripts/jc-supabase.js. Related: legal-tools-hub.html, index.html |
| `drafting.html` | `drafting.html` | Workspace & drafting | Private or role-restricted; exact checks remain in existing handlers/RLS | Drafting & Applications | 1 DOM IDs; 25 local navigation hrefs; scripts: /scripts/nav-dropdown.js, /scripts/jc-nav-areas.js. Related: /, /about, /services, /case-management |
| `events.html` | `events.html` | Public website | Public page unless existing route/auth logic states otherwise | Webinars, seminars and sessions — upcoming and past. | 2 DOM IDs; 26 local navigation hrefs; scripts: /scripts/nav-dropdown.js, /scripts/jc-nav-areas.js. Related: /, /about, /services, /case-management |
| `faqs.html` | `faqs.html` | Public website | Public page unless existing route/auth logic states otherwise | Frequently asked questions | 23 local navigation hrefs; scripts: /scripts/nav-dropdown.js, /scripts/public-tools-visibility.js. Related: /, /about, /services, /case-management |
| `google8b5f8c9ab9084128.html` | `google8b5f8c9ab9084128.html` | Public website | Public page unless existing route/auth logic states otherwise | Google8B5F8C9Ab9084128 | . Related: No local navigation hrefs found |
| `ict-tools.html` | `ict-tools.html` | Legal library & research | Public page unless existing route/auth logic states otherwise | Official-source references, not guesses | 11 DOM IDs; 2 local navigation hrefs; scripts: /scripts/public-tools-visibility.js, scripts/jc-supabase.js. Related: legal-tools-hub.html, legal-research.html |
| `index.html` | `index.html` / main shell | Application shell / public website | Public page unless existing route/auth logic states otherwise | We'll be right back; A private office for the practice, research and teaching of law.; Every part of the practice, organised the way it is actually worked. | 344 DOM IDs; 326 local navigation hrefs; 71 hash anchors; scripts: /scripts/app-part1.js, /scripts/app-part2.js. Related: /manifest.json, /about, /services, /case-management |
| `lawyer-profile.html` | `lawyer-profile.html` | Administration & account | Private or role-restricted; exact checks remain in existing handlers/RLS | Opt-in lawyer directory profile | 17 DOM IDs; 3 local navigation hrefs; scripts: scripts/jc-supabase.js. Related: index.html, index.html#directory, member-settings.html |
| `lecture.html` | `lecture.html` | Learning & teaching | Public browse or signed-in learning role; exact access remains source-controlled | Lecture | 3 DOM IDs; 25 local navigation hrefs; scripts: /scripts/nav-dropdown.js, /scripts/public-tools-visibility.js. Related: /, /about, /services, /case-management |
| `legal-research.html` | `legal-research.html` | Legal library & research | Public page unless existing route/auth logic states otherwise | Pakistan Legal Research | 7 DOM IDs; 8 local navigation hrefs; scripts: /scripts/jc-supabase.js. Related: /, /about, /services, /library |
| `legal-tools-hub.html` | `legal-tools-hub.html` | Public website | Public page unless existing route/auth logic states otherwise | Legal research & practice tools; Legal research library; Quick references | 10 local navigation hrefs. Related: index.html, library.html, legal-research.html, contact.html |
| `library.html` | `library.html` | Legal library & research | Public page unless existing route/auth logic states otherwise | Pakistan Legal Library | 49 local navigation hrefs; scripts: /scripts/public-tools-visibility.js. Related: /, /about, /services, /case-management |
| `member-settings.html` | `member-settings.html` | Administration & account | Private or role-restricted; exact checks remain in existing handlers/RLS | Membership & access; Your membership records; Your access entitlements | 4 DOM IDs; 3 local navigation hrefs; scripts: scripts/jc-supabase.js. Related: index.html, lawyer-profile.html, index.html#digest |
| `module-detail.html` | `module-detail.html` | Learning & teaching | Public browse or signed-in learning role; exact access remains source-controlled | Module | 4 DOM IDs; 25 local navigation hrefs; scripts: /scripts/nav-dropdown.js, /scripts/public-tools-visibility.js. Related: /, /about, /services, /case-management |
| `notices.html` | `notices.html` | Public website | Public page unless existing route/auth logic states otherwise | What's new, formally stated. | 2 DOM IDs; 26 local navigation hrefs; scripts: /scripts/nav-dropdown.js, /scripts/jc-nav-areas.js. Related: /, /about, /services, /case-management |
| `offline.html` | `offline.html` | Public website | Public page unless existing route/auth logic states otherwise | You're offline | . Related: No local navigation hrefs found |
| `practice-area.html` | `practice-area.html` | Public website | Public page unless existing route/auth logic states otherwise | Contact us about this matter; Practice area not found; ' + data.name + ' | 11 DOM IDs; 24 local navigation hrefs; scripts: /scripts/jc-nav-areas.js, /scripts/nav-dropdown.js. Related: /, /about, /services, /case-management |
| `pricing.html` | `pricing.html` | Public website | Public page unless existing route/auth logic states otherwise | Simple, one-time course pricing; How payment works | 1 DOM IDs; 21 local navigation hrefs; scripts: /scripts/nav-dropdown.js, /scripts/public-tools-visibility.js. Related: /, /about, /services, /case-management |
| `privacy.html` | `privacy.html` | Public website | Public page unless existing route/auth logic states otherwise | Privacy Policy; 1. Who operates this app; 2. Information we collect | 5 local navigation hrefs. Related: /, /pricing, /faqs, /privacy |
| `publication.html` | `publication.html` | Legal library & research | Public page unless existing route/auth logic states otherwise | ${esc(a.title)} | 11 DOM IDs; 23 local navigation hrefs; scripts: /scripts/nav-dropdown.js, /scripts/jc-nav-areas.js. Related: /, /about, /services, /case-management |
| `quick-references.html` | `quick-references.html` | Legal library & research | Public page unless existing route/auth logic states otherwise | Quick references, clearly sourced | 6 DOM IDs; 3 local navigation hrefs; scripts: /scripts/public-tools-visibility.js, scripts/jc-supabase.js. Related: /, /legal-research.html, /legal-tools-hub.html |
| `quiz.html` | `quiz.html` | Learning & teaching | Public browse or signed-in learning role; exact access remains source-controlled | Quiz | 3 DOM IDs; 25 local navigation hrefs; scripts: /scripts/nav-dropdown.js, /scripts/public-tools-visibility.js. Related: /, /about, /services, /case-management |
| `services.html` | `services.html` | Public website | Public page unless existing route/auth logic states otherwise | Services in Practice; Practice Areas | 2 DOM IDs; 33 local navigation hrefs; scripts: /scripts/nav-dropdown.js, /scripts/jc-nav-areas.js. Related: /, /about, /services, /case-management |
| `succession.html` | `succession.html` | Workspace & drafting | Private or role-restricted; exact checks remain in existing handlers/RLS | Succession & Inheritance | 2 DOM IDs; 25 local navigation hrefs; scripts: /scripts/nav-dropdown.js, /scripts/jc-nav-areas.js. Related: /, /about, /services, /case-management |
| `syllabus-adsj.html` | `syllabus-adsj.html` | Learning & teaching | Public browse or signed-in learning role; exact access remains source-controlled | ADSJ Syllabus; Contents; ADSJ BS-20 — Overview | 14 DOM IDs; 41 local navigation hrefs; 12 hash anchors; scripts: /scripts/nav-dropdown.js, /scripts/public-tools-visibility.js. Related: /, /about, /services, /case-management |
| `syllabus-civil-judge.html` | `syllabus-civil-judge.html` | Learning & teaching | Public browse or signed-in learning role; exact access remains source-controlled | Civil Judge Syllabus; Contents; Civil Judge BS-17 — Overview | 14 DOM IDs; 41 local navigation hrefs; 12 hash anchors; scripts: /scripts/nav-dropdown.js, /scripts/public-tools-visibility.js. Related: /, /about, /services, /case-management |
| `syllabus-gat.html` | `syllabus-gat.html` | Learning & teaching | Public browse or signed-in learning role; exact access remains source-controlled | GAT Syllabus; Contents; What is GAT? | 11 DOM IDs; 38 local navigation hrefs; 9 hash anchors; scripts: /scripts/nav-dropdown.js, /scripts/public-tools-visibility.js. Related: /, /about, /services, /case-management |
| `syllabus-lat.html` | `syllabus-lat.html` | Learning & teaching | Public browse or signed-in learning role; exact access remains source-controlled | LAT Syllabus; Contents; What is LAT? | 13 DOM IDs; 39 local navigation hrefs; 10 hash anchors; scripts: /scripts/nav-dropdown.js, /scripts/public-tools-visibility.js. Related: /, /about, /services, /case-management |
| `syllabus-llb.html` | `syllabus-llb.html` | Learning & teaching | Public browse or signed-in learning role; exact access remains source-controlled | LLB Syllabus; Contents — Semesters; Program Overview | 13 DOM IDs; 40 local navigation hrefs; 11 hash anchors; scripts: /scripts/nav-dropdown.js, /scripts/public-tools-visibility.js. Related: /, /about, /services, /case-management |
| `syllabus-llm.html` | `syllabus-llm.html` | Learning & teaching | Public browse or signed-in learning role; exact access remains source-controlled | LLM Syllabus; Contents; Introduction to LLM | 10 DOM IDs; 37 local navigation hrefs; 8 hash anchors; scripts: /scripts/nav-dropdown.js, /scripts/jc-nav-areas.js. Related: /, /about, /services, /case-management |
| `syllabus-overview.html` | `syllabus-overview.html` | Learning & teaching | Public browse or signed-in learning role; exact access remains source-controlled | Law Syllabus Portal; Law Syllabus Portal Pakistan; LAT | 2 DOM IDs; 34 local navigation hrefs; scripts: /scripts/nav-dropdown.js, /scripts/public-tools-visibility.js. Related: /, /about, /services, /case-management |
| `syllabus-shell.html` | `syllabus-shell.html` | Learning & teaching | Public browse or signed-in learning role; exact access remains source-controlled | Syllabus Shell | 8 DOM IDs; 8 local navigation hrefs; 7 hash anchors. Related: #about, #services, #courses-public, #library |
| `terms.html` | `terms.html` | Public website | Public page unless existing route/auth logic states otherwise | Terms of Service; 1. What JurisCraft is; 2. Not legal advice | 5 local navigation hrefs. Related: /, /pricing, /faqs, /privacy |
| `training.html` | `training.html` | Learning & teaching | Public browse or signed-in learning role; exact access remains source-controlled | Training | 1 DOM IDs; 24 local navigation hrefs; scripts: /scripts/nav-dropdown.js, /scripts/public-tools-visibility.js. Related: /, /about, /services, /case-management |
| `workflows.html` | `workflows.html` | Workspace & drafting | Private or role-restricted; exact checks remain in existing handlers/RLS | Case Compiler, Matter Review & Research Lab; Run output; Your recent saved runs | 14 DOM IDs; 2 local navigation hrefs; scripts: /scripts/public-tools-visibility.js, scripts/jc-supabase.js. Related: legal-research.html, legal-tools-hub.html |

## Main shell and panel evidence

The main shell contains source-confirmed navigation group IDs including `nav-group-drafting`, `nav-group-legal-library`, `nav-group-learning-teaching`, and `nav-group-administration`. It also contains panel and control IDs for cases, dashboard, library, drafting, applications, courses, teaching, batches, certificates, notifications, and administration. These IDs are preserved and are not a request to rename or duplicate features.

## Deployment route aliases

| Public route | Destination |
|---|---|
| `/about` | `/about.html` |
| `/services` | `/services.html` |
| `/library` | `/library.html` |
| `/courses` | `/courses.html` |
| `/contact` | `/contact.html` |
| `/privacy` | `/privacy.html` |
| `/terms` | `/terms.html` |
| `/training` | `/training.html` |
| `/pricing` | `/pricing.html` |
| `/faqs` | `/faqs.html` |
| `/case-management` | `/case-management.html` |
| `/drafting` | `/drafting.html` |
| `/succession` | `/succession.html` |
| `/practice-area` | `/practice-area.html` |
| `/legal-research` | `/legal-research.html` |
| `/quick-references` | `/quick-references.html` |
| `/ict-tools` | `/ict-tools.html` |
| `/legal-tools-hub` | `/legal-tools-hub.html` |
| `/workflows` | `/workflows.html` |
| `/community` | `/community.html` |
| `/desk` | `/desk.html` |
| `/member-settings` | `/member-settings.html` |
| `/admin-enquiries` | `/admin-enquiries.html` |
| `/lawyer-profile` | `/lawyer-profile.html` |
| `/publication` | `/publication.html` |
| `/course-detail` | `/course-detail.html` |
| `/module-detail` | `/module-detail.html` |
| `/lecture` | `/lecture.html` |
| `/quiz` | `/quiz.html` |
| `/course-track` | `/course-track.html` |
| `/syllabus-overview` | `/syllabus-overview.html` |
| `/syllabus-lat` | `/syllabus-lat.html` |
| `/syllabus-gat` | `/syllabus-gat.html` |
| `/syllabus-llb` | `/syllabus-llb.html` |
| `/syllabus-llm` | `/syllabus-llm.html` |
| `/syllabus-adsj` | `/syllabus-adsj.html` |
| `/syllabus-civil-judge` | `/syllabus-civil-judge.html` |
| `/blog` | `/blog.html` |
| `/articles` | `/articles.html` |
| `/events` | `/events.html` |
| `/notices` | `/notices.html` |
| `/features/phase2/quick-references.html` | `/quick-references.html` |
| `/features/phase5/ict-tools.html` | `/ict-tools.html` |

## Missing evidence

Role access, data relationships, dynamic JavaScript routes, and private runtime transitions require authenticated browser verification before they can be classified as verified. The source-derived link findings are in `JurisCraft-Internal-Linking-Matrix.md`.
