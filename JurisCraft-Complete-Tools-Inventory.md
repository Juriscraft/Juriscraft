# JurisCraft complete tools inventory

**Inventory date:** 2026-12-10  
**Authoritative source:** `/home/ubuntu/Juriscraft` on branch `priority/student-credentials-auth-nav-20261210`  
**Scope:** Public pages, authenticated dashboard panels, ICT tools, Legal Tools Hub, Desk, Workflows, research, drafting, documents, education, credentials, and embedded utilities. This inventory describes the code that exists; a page being loadable is not treated as proof that every workflow is production-complete.

## Status vocabulary

- **Operational:** the source contains an implemented path with validation or guarded empty/error handling and no known blocking defect from static inspection.
- **Incomplete:** a usable path exists, but it is illustrative, narrow, dependent on unavailable verified data, or missing required production behavior.
- **Broken/blocked:** the source path is present but cannot be verified or used under the current data, authentication, migration, or hosting conditions.

## Public and standalone legal tools

### Succession & Inheritance calculator

1. **Tool name:** Public Muslim/Hanafi succession calculator.
2. **Existing page or panel:** `succession.html`, with the public calculator mounted in the succession card.
3. **Source file and JavaScript function:** `scripts/public-succession-calc.js`; `calcMuslimIntestate`, `readHeirsFromForm`, `runCalculator`, `renderForm`.
4. **Purpose:** Estimate shares in the supported common Muslim/Hanafi intestate family configuration.
5. **Current functionality:** Accepts spouse, parents, sons, daughters, estate amount, deductions, and bequest information; validates duplicate/unsupported conditions; calculates fixed and residuary shares; shows warnings and reconciliation; public persistence is deliberately not used.
6. **Input fields:** Husband, wives, father, mother, sons, daughters, estate value, debts/expenses, and bequest amount.
7. **Calculation or processing logic:** Exact fractional share arithmetic, estate deductions, bequest cap, and common nuclear-family Hanafi rules. Invalid or unsupported heir combinations are blocked or flagged.
8. **Current limitations:** Does not cover every heir, personal law, special case, provincial procedure, or certificate/probate determination. It is an estimate and not a legal determination.
9. **Required improvements:** Keep this engine as the source of truth; add boundary QA evidence, clearer source/version wording, and shared presentation only if it does not duplicate calculation logic.
10. **Operational state:** Operational within its documented scope; requires professional review outside that scope.

### Authenticated succession worksheet

1. **Tool name:** Authenticated succession case calculator and save/history workflow.
2. **Existing page or panel:** `index.html`, authenticated `succession` panel and succession case detail.
3. **Source file and JavaScript function:** `scripts/app-main.js`; imports `scripts/features/succession-calculator.js`, including `calcMuslimIntestate`, `computeSuccessionEstate`, and the succession save/detail handlers.
4. **Purpose:** Manage succession matters, heirs, estate items, calculations, and case-linked history.
5. **Current functionality:** Creates and lists succession matters, records heirs and estate facts, calculates supported shares, persists calculation detail through existing tables, and exposes status, warnings, and review states.
6. **Input fields:** Deceased and case facts, proceeding type, will flag, heirs and relationships, estate items, deductions, bequest, and review/status controls.
7. **Calculation or processing logic:** Shared pure calculation module plus existing Supabase persistence and owner/role policies.
8. **Current limitations:** Authenticated runtime requires a valid role/session and existing database records/policies. The legal engine remains limited to its documented supported family case.
9. **Required improvements:** Preserve schema/RLS/RPCs; add QA evidence for save/history and incomplete facts; do not create a second succession engine.
10. **Operational state:** Operational when authenticated and backed by the existing schema; controlled runtime verification remains session/data dependent.

### ICT verified-reference browser

1. **Tool name:** ICT legal rules and directories browser.
2. **Existing page or panel:** `ict-tools.html`.
3. **Source file and JavaScript function:** Inline module in `ict-tools.html`; queries `ict_legal_rule_versions` and renders Courts, Limitation, Fees/Stamp/Jurisdiction, Police Directory, and Benches/Statistics views.
4. **Purpose:** Browse published, verified reference records and selected directory information.
5. **Current functionality:** Filters verified/published rule records, displays source URLs/citations/effective dates, and provides a guarded illustrative calendar-days or percentage calculation when a rule record supplies compatible parameters.
6. **Input fields:** Search/filter terms, selected directory/rule view, and limited numeric/date inputs for the illustrative calculation.
7. **Calculation or processing logic:** Uses the selected Supabase rule's `calculation_mode` and `formula_parameters`; it does not derive a complete statutory schedule.
8. **Current limitations:** No complete court-fee schedule, limitation schedule, holiday/exclusion engine, or authoritative universal percentage is seeded. It explicitly avoids results when a verified rule is absent.
9. **Required improvements:** Reframe the computation as reference-only, add the shared verified-rule engine only for supported records, and route unsupported cases to professional review.
10. **Operational state:** Operational as a verified-reference browser; incomplete as a court-fee or limitation calculator.

### Legal Tools Hub directory

1. **Tool name:** Legal Tools Hub.
2. **Existing page or panel:** `legal-tools-hub.html`.
3. **Source file and JavaScript function:** Page markup and shared navigation scripts, including `scripts/jc-nav-areas.js` and `scripts/public-tools-visibility.js` where applicable.
4. **Purpose:** Directory and entry point for legal research, ICT references, succession, Desk, Workflows, and related features.
5. **Current functionality:** Presents links/cards to existing tools and explains public/private access boundaries.
6. **Input fields:** Navigation/search interaction only; no independent legal calculation inputs.
7. **Calculation or processing logic:** None; delegates to linked tools.
8. **Current limitations:** Directory status can overstate readiness if linked tools are only references or require authentication/data migrations.
9. **Required improvements:** Add explicit operational labels, scope descriptions, verified-source indicators, and contextual links to the shared Court Fee, Limitation, and Age tools without duplicating engines.
10. **Operational state:** Operational as a directory; integration upgrade required.

### Legal Research library and search

1. **Tool name:** Legal Research library.
2. **Existing page or panel:** `legal-research.html`.
3. **Source file and JavaScript function:** Inline module in `legal-research.html`; verified statute, judgment, glossary, and source rendering/query handlers.
4. **Purpose:** Search and read published, verified statutes, sections, judgments, and glossary definitions.
5. **Current functionality:** Searches verified records, renders source metadata, loads statute sections, filters judgments/glossary entries, and shows empty/error states.
6. **Input fields:** Search term, selected research category, and glossary language.
7. **Calculation or processing logic:** Database filtering and safe text/URL rendering; no legal inference engine.
8. **Current limitations:** Results depend on published verified records. The page does not itself establish current applicability or calculate fees/periods.
9. **Required improvements:** Add links to calculator rule records and source/effective-date context; preserve verified-only filtering.
10. **Operational state:** Operational for available verified records; data-dependent.

### Quick Legal References and Glossary

1. **Tool name:** Quick references and glossary search.
2. **Existing page or panel:** `quick-references.html`.
3. **Source file and JavaScript function:** `scripts/phase2.js`; `sectionSearch`, `glossarySearch`, `search`, `cleanQuery`, `urlOrNull`.
4. **Purpose:** Fast lookup of verified statute sections and published glossary terms.
5. **Current functionality:** Searches two tabs, supports English/Urdu glossary selection, limits/cleans query text, validates source URLs, and renders verified results.
6. **Input fields:** Search text, reference type, and language.
7. **Calculation or processing logic:** Text matching and Supabase queries; no calculation.
8. **Current limitations:** Depends on verified/published data and does not provide full statutory interpretation.
9. **Required improvements:** Cross-link supported calculator rules and show when a term or section is not a calculator rule.
10. **Operational state:** Operational for available data.

## Private Desk and Workflow tools

### Matter Desk

1. **Tool name:** Private Matter Desk.
2. **Existing page or panel:** `desk.html`.
3. **Source file and JavaScript function:** Inline module; `loadCases`, `safeList`, `loadDesk`, and link/unlink submit handlers.
4. **Purpose:** View a user's cases and connect saved drafts/sessions to a selected case.
5. **Current functionality:** Loads owner-scoped cases, tasks, hearings, notes, documents, linked drafts/sessions, and permits linking/unlinking through existing tables and RLS.
6. **Input fields:** Case selection, artifact selection, and link action.
7. **Calculation or processing logic:** Scoped Supabase reads and inserts/deletes; no legal calculation.
8. **Current limitations:** Requires sign-in and applicable Phase 4 schema/migrations. It does not create or modify source case artifacts when linking.
9. **Required improvements:** Add contextual calculator links from the selected matter and preserve owner checks and zero-row/error handling.
10. **Operational state:** Operational when authenticated and migration state is present; otherwise blocked by access/data state.

### Case Compiler, Matter Review, Research Lab

1. **Tool name:** Private legal workflows.
2. **Existing page or panel:** `workflows.html`.
3. **Source file and JavaScript function:** Inline module; `setMode`, `compilerSources`, `doWork`, `loadHistory`.
4. **Purpose:** Process private notes, review matter text, and request citations from the verified legal library.
5. **Current functionality:** Supports pasted text, text/Markdown files, image OCR for compiler mode, AI consent, optional case linking, private run persistence, output display, history, and deletion.
6. **Input fields:** Mode, run title, optional case, source text/files, and AI consent.
7. **Calculation or processing logic:** Supabase Edge Functions `ai-services` and `legal-tools`, plus private run tables; no automatic insertion into case data.
8. **Current limitations:** PDF files are not directly ingested; AI output is advisory; runtime depends on authentication, functions, migrations, and provider configuration.
9. **Required improvements:** Add research links to limitation/court-fee sources and display legal-rule confidence/verification status without treating AI output as a calculator result.
10. **Operational state:** Operational path with authentication/provider/data dependencies.

## Authenticated application utilities

### Case management

1. **Tool name:** Cases and case-detail workspace.
2. **Existing page or panel:** `index.html`, `#pn-cases`, and case detail panels; also `case-management.html` as a public/standalone entry point.
3. **Source file and JavaScript function:** `scripts/app-main.js`; `initPanels`, case list/detail loaders, save/update/delete handlers, and centralized action dispatch.
4. **Purpose:** Create, search, filter, view, and manage owner-scoped legal cases.
5. **Current functionality:** Case creation/editing, status filtering, case detail, linked hearings/parties/documents/tasks, and role-gated access.
6. **Input fields:** Title, reference number, court, case type/status, dates, facts and linked records.
7. **Calculation or processing logic:** Supabase CRUD and role/RLS enforcement; no legal formula.
8. **Current limitations:** Requires authenticated role and backend policies; legal deadlines are not currently calculated by this panel.
9. **Required improvements:** Add a contextual Limitation and Court Fee launcher using shared pure modules and case facts, without changing case schema.
10. **Operational state:** Operational subject to authenticated fixtures.

### Hearings and schedule

1. **Tool name:** Hearing calendar and daily schedule.
2. **Existing page or panel:** Authenticated dashboard `schedule` panel, case detail, and Desk activity.
3. **Source file and JavaScript function:** `scripts/app-main.js`; `loadDashHearings`, schedule loaders and hearing CRUD handlers.
4. **Purpose:** Track hearing dates, purposes, times, and next-hearing reminders.
5. **Current functionality:** Lists upcoming hearings, links them to cases, supports creation/update in the authenticated workspace, and shows empty/error states.
6. **Input fields:** Case, hearing date/time, purpose, next hearing date, and notes.
7. **Calculation or processing logic:** Date sorting/filtering and Supabase CRUD; no statutory deadline computation.
8. **Current limitations:** Does not calculate limitation periods or court filing deadlines; holidays and extensions are not inferred.
9. **Required improvements:** Add a clearly separate review-only Limitation link, never silently converting a hearing date into a legal deadline.
10. **Operational state:** Operational subject to authentication/data.

### Tasks and notes

1. **Tool name:** Tasks and case notes.
2. **Existing page or panel:** Authenticated `tasks` and `notes` panels, dashboard summaries, Desk.
3. **Source file and JavaScript function:** `scripts/app-main.js`; `loadStats`, `loadOverviewSummary`, task/note loaders and action handlers.
4. **Purpose:** Track work items, due dates, priorities, and private notes.
5. **Current functionality:** Create/list/filter/complete tasks, show overdue/today/upcoming states, and save notes under existing owner policies.
6. **Input fields:** Task title, case, due date, priority, status, note title/body.
7. **Calculation or processing logic:** Date comparisons against today and database filtering; no legal calculation.
8. **Current limitations:** Due dates are operational reminders, not limitation deadlines.
9. **Required improvements:** Add labels distinguishing task due dates from statutory last dates and offer an explicit calculator handoff.
10. **Operational state:** Operational subject to authenticated data.

### Parties and client case view

1. **Tool name:** Parties directory and client read-only case view.
2. **Existing page or panel:** Authenticated `parties` and `mycase` panels.
3. **Source file and JavaScript function:** `scripts/app-main.js`; party and client-case loaders/actions.
4. **Purpose:** Maintain parties shared across matters and expose a client's authorized case information.
5. **Current functionality:** Party creation/editing/listing and read-only linked case/hearing/document/invoice display for clients.
6. **Input fields:** Party identity/contact/role fields and case selection where applicable.
7. **Calculation or processing logic:** Supabase CRUD and role/RLS constraints; no legal calculation.
8. **Current limitations:** Does not infer legal capacity, age, standing, or eligibility.
9. **Required improvements:** Link to Age only as a chronological reference and keep legal eligibility separate.
10. **Operational state:** Operational subject to role fixtures and RLS.

### AI Ingestion Hub

1. **Tool name:** AI ingestion and fact extraction.
2. **Existing page or panel:** Authenticated `ingest` panel.
3. **Source file and JavaScript function:** `scripts/app-main.js`; ingestion UI/actions and existing AI service calls.
4. **Purpose:** Extract candidate case, hearing, and party facts from dictated or pasted notes before user review.
5. **Current functionality:** Accepts raw text/audio-adjacent note input, sends it to the configured AI service, and requires review before applying facts.
6. **Input fields:** Raw note/transcript and review/apply controls.
7. **Calculation or processing logic:** Existing Edge Function/AI extraction; no authoritative legal calculation.
8. **Current limitations:** AI output may be incomplete or wrong and is not automatically authoritative.
9. **Required improvements:** Permit an explicit handoff to calculators only after user confirmation and preserve the no-automatic-application rule.
10. **Operational state:** Operational path with provider/auth dependencies.

### Court Drafting and Applications

1. **Tool name:** Drafting Studio and application drafting.
2. **Existing page or panel:** Authenticated `drafting` group in `index.html`; standalone `drafting.html`.
3. **Source file and JavaScript function:** `scripts/app-main.js`, `scripts/legal-library.js`, and drafting-related handlers; shared mic/grammar helpers `attachMicButtons` and `fixGrammarFor`.
4. **Purpose:** Prepare law-aware court drafts, applications, pleadings, grounds, and prayers.
5. **Current functionality:** Draft language/type selection, court-aware structure, verified-reference markers, saved drafting sessions, and text assistance.
6. **Input fields:** Draft language, document type, facts, grounds, prayer, court/reference selections, and session metadata.
7. **Calculation or processing logic:** Template/rendering and optional AI assistance; no fee or limitation formula.
8. **Current limitations:** References may be reference-only; drafting output requires lawyer review and filing rules are not universally inferred.
9. **Required improvements:** Add contextual Court Fee and Limitation handoffs showing assumptions and source status before filing.
10. **Operational state:** Operational within access/provider scope.

### Moot Court Memorial

1. **Tool name:** Moot Court memorial workspace.
2. **Existing page or panel:** Authenticated drafting group and `scripts/moot-court.js`.
3. **Source file and JavaScript function:** `initMoot`, `mootGenerate`, `mootCopy`, `mootSaveSession`, `mootToggleSessionsList`, `mootOpenSession`, `mootDeleteSession`.
4. **Purpose:** Generate, copy, save, and reopen moot memorial work.
5. **Current functionality:** Separate memorial drafting flow with saved sessions and AI-assisted generation.
6. **Input fields:** Moot facts/issues and memorial content fields defined by the module.
7. **Calculation or processing logic:** Text generation and persistence; no legal calculator.
8. **Current limitations:** Generated content needs review and does not establish filing fees, deadlines, or eligibility.
9. **Required improvements:** Keep separate from statutory calculators; provide only optional reference links.
10. **Operational state:** Operational subject to access/provider/data state.

### Legal Library and Pakistan case law

1. **Tool name:** Pakistan Legal Library and case-law integration.
2. **Existing page or panel:** Authenticated `library` panel and `library.html`.
3. **Source file and JavaScript function:** `scripts/legal-library.js`, `scripts/pcl-case-law.js`, and `app-main.js` library loaders.
4. **Purpose:** Search and use verified legal content and case-law references in research/drafting.
5. **Current functionality:** Verified content browsing, case-law search/integration, source metadata, and drafting reference support.
6. **Input fields:** Search text, filters, selected source/case, and drafting insertion controls where enabled.
7. **Calculation or processing logic:** Database/API search and safe rendering; no independent fee/limitation/age formula.
8. **Current limitations:** Availability depends on verified records and source freshness.
9. **Required improvements:** Connect calculator source records and effective dates; preserve verified-only behavior.
10. **Operational state:** Operational for available records.

### Teaching Hub, courses, lectures, quizzes, assignments, results

1. **Tool name:** Course catalog and learning utilities.
2. **Existing page or panel:** `courses.html`, `course-detail.html`, `course-track.html`, `module-detail.html`, `lecture.html`, `quiz.html`, `training.html`, syllabus pages, and authenticated Teaching Hub panels.
3. **Source file and JavaScript function:** `scripts/public-course-catalog.js`, `scripts/public-course-detail.js`, `scripts/syllabus-router-patch.js`, `scripts/app-main.js`, and course/quiz handlers.
4. **Purpose:** Browse tracks, courses, modules, lectures, quizzes, assignments, notes, and results.
5. **Current functionality:** Public catalog/detail pages; authenticated course access, course notes, quizzes, assignments, results, and role-gated teaching/admin workflows.
6. **Input fields:** Track/course/module selection, enrollment/session state, quiz answers, assignment uploads, notes, and result filters.
7. **Calculation or processing logic:** Course/quiz scoring, enrollment/access queries, file validation, and progress/result rendering.
8. **Current limitations:** Legal calculators are not embedded in these tools; quiz results are educational rather than legal determinations.
9. **Required improvements:** Add an Age calculator entry only where a genuine educational eligibility use exists, with general-majority labeling; preserve course/payment/access contracts.
10. **Operational state:** Operational subject to publication, enrollment, role, and backend data state.

### Certificates, credentials, student ID, profile/settings

1. **Tool name:** Credential verification, certificate manager, student ID, member settings, and profile utilities.
2. **Existing page or panel:** Authenticated `certmgr`, `myid`, profile/settings; public verification route in `index.html`; `member-settings.html`.
3. **Source file and JavaScript function:** `scripts/app-main.js`; `renderVerify`, profile save/upload, certificate/student-ID RPC calls and management handlers.
4. **Purpose:** Issue/view authorized credentials, manage profile data, and verify certificates/student IDs.
5. **Current functionality:** Public verification through existing security-definer RPCs, role-aware certificate view/issue behavior, profile updates, and avatar/document validation.
6. **Input fields:** Verification token, profile fields, avatar, credential metadata, and admin/teacher controls where allowed.
7. **Calculation or processing logic:** RPC verification and storage/profile workflows; no legal calculator.
8. **Current limitations:** Requires existing auth/RLS/RPC/storage contracts; credential validity is not legal-majority or court-fee validity.
9. **Required improvements:** Keep isolated from Age/legal eligibility logic and preserve private verification boundaries.
10. **Operational state:** Operational subject to auth/RPC/storage state.

### Publications and community

1. **Tool name:** Articles, blog, events, notices, publications, and community draft/save utilities.
2. **Existing page or panel:** `articles.html`, `blog.html`, `events.html`, `notices.html`, `publication.html`, `community.html`, authenticated Publications panel.
3. **Source file and JavaScript function:** `scripts/publications-listing.js`, `scripts/app-main.js`, and publication/community handlers.
4. **Purpose:** Publish or browse legal education, research, announcements, and community content.
5. **Current functionality:** Public listings/detail views and authenticated draft/save/publish moderation paths.
6. **Input fields:** Publication title/type/body, media, status, search/filter, and community draft fields.
7. **Calculation or processing logic:** Content CRUD, listing filters, and publication status; no legal calculation.
8. **Current limitations:** Published content is not a substitute for verified statute rules unless marked and sourced.
9. **Required improvements:** Allow source-register links in relevant educational content; do not embed unsupported legal results.
10. **Operational state:** Operational subject to publication and moderation data.

## Page-by-page completion matrix

| Page or panel | Tool units | Current state | Calculator integration target | Evidence/next action |
|---|---|---|---|---|
| `legal-tools-hub.html` | Directory | Operational | Link shared Court Fee, Limitation, Age, Succession entries with scope labels | Add status/source cards |
| `succession.html` | Public succession | Operational in scope | Preserve existing engine | Run boundary and print QA |
| `index.html#succession` | Auth succession | Operational with auth/data dependency | Preserve shared engine | Verify with controlled authenticated fixture |
| `ict-tools.html` | Rule browser; illustrative fee/limitation | Incomplete as calculator | Use verified-rule records only | Remove ambiguity and document unsupported paths |
| `legal-research.html` | Statute/judgment/glossary research | Operational for verified records | Link source/effective records | Add calculator source context |
| `quick-references.html` | Verified section/glossary search | Operational for verified records | Link supported rules | Keep verified-only query behavior |
| `desk.html` | Matter activity and artifact links | Operational with auth/migration dependency | Contextual case calculator launchers | Preserve owner/RLS checks |
| `workflows.html` | Compiler/review/research | Operational with auth/provider dependency | Research-only links; no automatic legal result | Preserve consent and private history |
| `case-management.html` / `index.html#cases` | Case CRUD/detail | Operational with auth/data dependency | Limitation and Court Fee handoff | No schema change |
| `index.html#schedule` | Hearings/schedule | Operational with auth/data dependency | Deadline review link only | Separate reminder from statutory date |
| `index.html#tasks` / notes | Tasks and notes | Operational with auth/data dependency | Label statutory deadline versus task due date | Preserve CRUD |
| `index.html#parties` / `#mycase` | Parties/client view | Operational with role/RLS dependency | Chronological Age reference only | No eligibility inference |
| `index.html#ingest` | AI fact extraction | Operational with provider dependency | User-confirmed calculator handoff | Keep no-auto-apply rule |
| `drafting.html` / `index.html#drafting` | Drafting/applications | Operational with access/provider dependency | Court Fee/Limitation context before filing | Preserve saved sessions |
| `index.html#moot` | Moot memorial | Operational with access/provider dependency | No calculator engine | Optional source links only |
| `library.html` / `index.html#library` | Legal library/case law | Operational for records | Source register and rule links | Preserve verified-only filtering |
| Course/lecture/quiz/assignment pages | Education | Operational with publication/enrollment dependency | Age only where relevant and labeled | Preserve course/payment/access logic |
| Credential/profile pages | Credentials/settings | Operational with auth/RPC/storage dependency | No calculator coupling | Preserve verification boundaries |
| Publication/community pages | Content utilities | Operational with publication dependency | Source links in educational articles | No unsupported rules |

## Implementation boundary recorded by this inventory

The additive implementation should create one pure date/calculation module and one reusable UI integration. The Court Fee engine may expose only explicitly verified rules. The first supported fixed rule is the narrow Punjab Family Courts Act section 19 rule documented in the source register. The Limitation calculator should remain review-only until an official, accessible schedule and applicable amendments are verified. The Age calculator can be fully chronological and can separately display the Majority Act reference without making an eligibility determination. Existing succession logic remains unchanged.

## Additional tools added in the next batch

### Date & Calendar Utility

1. **Tool name:** Date & Calendar Utility.
2. **Existing page or panel:** `legal-calculators.html#date-utility`.
3. **Source file and JavaScript function:** `scripts/features/legal-calculators.js`; `calculateDateInterval` and `addCalendarDays`, wired by the page module.
4. **Purpose:** Calendar interval and offset arithmetic for planning, chronology, and preparation.
5. **Current functionality:** Calculates inclusive or exclusive total days, weeks/remainder days, and adds or subtracts whole calendar days.
6. **Input fields:** Start date, end date, inclusive checkbox, and optional signed day offset.
7. **Calculation or processing logic:** UTC date arithmetic with strict calendar-date validation.
8. **Current limitations:** It does not apply holidays, court closures, statutory exclusions, extensions, or legal deadline rules.
9. **Required improvements:** Keep the planning-only label; add a rule-backed deadline mode only after a source register and applicable rules are verified.
10. **Operational state:** Operational for calendar arithmetic; not a legal deadline determination.

### Document Text Utility

1. **Tool name:** Document Text Utility.
2. **Existing page or panel:** `legal-calculators.html#document-utility`.
3. **Source file and JavaScript function:** `scripts/features/legal-calculators.js`; `analyzeDocumentText`, wired by the page module.
4. **Purpose:** Support drafting and research preparation with local text metrics.
5. **Current functionality:** Counts words, characters, characters without spaces, paragraphs, lines, and estimates pages at 500 words per page.
6. **Input fields:** Pasted text up to the page's client-side limit.
7. **Calculation or processing logic:** Local string normalization and regular-expression counting; no network request and no persistence.
8. **Current limitations:** Page estimate is a display estimate, not a court filing page calculation or formatting certification.
9. **Required improvements:** Add optional local file reading only if needed, while preserving the no-upload privacy boundary.
10. **Operational state:** Operational for local text analysis.

The page-by-page matrix now includes `legal-calculators.html#date-utility` and `legal-calculators.html#document-utility` under the shared Legal Calculators page. Both tools are covered by the 12-test suite and the additional smoke checks recorded in `JurisCraft-More-Tools-Batch-Report.md`.
