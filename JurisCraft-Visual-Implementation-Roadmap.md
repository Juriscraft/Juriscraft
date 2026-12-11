# JurisCraft visual implementation roadmap

The redesign is implemented in controlled batches on the existing static HTML, CSS and vanilla JavaScript architecture. Each batch preserves routes, panel IDs, queries, handlers, authentication and role gates.

| Batch | Scope | Current status | Evidence needed |
|---|---|---|---|
| 1 | Tokens, widths, surfaces, buttons, dashboard metrics and tables | PARTIALLY COMPLETE | Build, tests, diff review |
| 2 | Authenticated sidebar, topbar, drawer states and nav groups | PARTIALLY COMPLETE | Keyboard and mobile browser run |
| 3 | Public shell, standalone nav and publication/course surfaces | PARTIALLY COMPLETE | Public screenshots at 1440/768/390 |
| 4 | Workspace, cases, succession, tasks, schedule, parties and notes | NOT IMPLEMENTED | Authenticated panel screenshots and data-state checks |
| 5 | Drafting, applications, Moot Memorial and legal tools | NOT IMPLEMENTED | Form, preview, save/load and overflow checks |
| 6 | Library, research, reader modal and citations | NOT IMPLEMENTED | Search, modal focus and table checks |
| 7 | Courses, syllabus, teaching and administration | NOT IMPLEMENTED | Role sessions and responsive table checks |
| 8 | Accessibility, visual consistency, regression and packaging | NOT IMPLEMENTED | Full QA evidence and release archive |

## Batch acceptance rules

Each batch must pass JavaScript syntax checks, relevant project tests, a production build and a diff review. Browser work must record viewport, route, result and evidence. Authenticated checks are BLOCKED when controlled accounts are unavailable. A visual change that requires a backend, database, RLS, Edge Function, storage, authentication, payment, access-rule or quiz-security change is documented and deferred.

## Rollback checkpoints

The baseline checkpoint is commit `261021f`, which contains route and sitemap repairs. The current visual batch is kept as a separate working change until its deployment and browser evidence are reviewed. Each future batch should be committed separately so a visual regression can be isolated without reverting route or backend protection work.

## Release sequence

Run tests and build. Review changed files. Commit the batch with the required attribution policy. Push to `main`. Wait for a READY Vercel deployment. Run public HTTP route checks. Capture screenshots at 1440px, 768px and 390px. Record console and network results. Package the repository and calculate SHA-256 only after final QA.
