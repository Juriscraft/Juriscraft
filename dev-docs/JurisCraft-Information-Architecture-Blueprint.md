# JurisCraft information architecture blueprint

This blueprint maps the requested target groups onto existing pages and panels. It does not add duplicate workflows or change permission rules. Every mapping is based on current filenames, titles, navigation IDs, or source-confirmed panel names.

## Target architecture

| Target group | Existing source pages/panels | Navigation rule | Open verification item |
|---|---|---|---|
| **Public website** | `about.html`, `services.html`, `courses.html`, `course-detail.html`, `library.html`, `publication.html`, `articles.html`, `blog.html`, `events.html`, `notices.html`, `pricing.html`, `faqs.html`, `contact.html`, `privacy.html`, `terms.html`, `index.html` | Keep existing routes and IDs; group related entry points without duplicating features. | Confirm cross-page links and empty/loading states. |
| **Workspace** | `index.html (hash/panel shell)`, `case-management.html`, `succession.html`, `desk.html` | Keep existing routes and IDs; group related entry points without duplicating features. | Confirm authenticated visibility, role gate, and back links in browser runtime. |
| **Drafting & applications** | `drafting.html`, `workflows.html`, `index.html (application/drafting panels)` | Keep existing routes and IDs; group related entry points without duplicating features. | Confirm authenticated visibility, role gate, and back links in browser runtime. |
| **Legal library & research** | `library.html`, `legal-research.html`, `quick-references.html`, `ict-tools.html`, `publication.html`, `articles.html`, `blog.html`, `index.html (library/research panels)` | Keep existing routes and IDs; group related entry points without duplicating features. | Confirm cross-page links and empty/loading states. |
| **Learning & teaching** | `courses.html`, `course-detail.html`, `course-track.html`, `module-detail.html`, `lecture.html`, `quiz.html`, `training.html`, `syllabus-overview.html`, `syllabus-shell.html`, `syllabus-*.html`, `index.html (course/teaching panels)` | Keep existing routes and IDs; group related entry points without duplicating features. | Confirm cross-page links and empty/loading states. |
| **My account** | `member-settings.html`, `lawyer-profile.html`, `index.html (profile/settings/notifications panels where present)` | Keep existing routes and IDs; group related entry points without duplicating features. | Confirm authenticated visibility, role gate, and back links in browser runtime. |
| **Administration** | `admin-enquiries.html`, `index.html (administration navigation groups and panels)` | Keep existing routes and IDs; group related entry points without duplicating features. | Confirm authenticated visibility, role gate, and back links in browser runtime. |

## Structural rules

Public content remains page-based and crawlable. Authenticated work remains in the existing `index.html` shell and hash/panel routing. Course, module, unit, lecture, quiz, notes, teacher, batch, and admin workflows remain separate where the source already separates them. Syllabus pages remain related public content and are not merged into course-management workflows.

## Navigation sequence candidates

Public collection → detail → existing sign-in or restricted action. Learning course → track/module → lecture/quiz where current pages expose the relationship. Workspace shell → active panel → detail view where existing handlers expose it. Administration remains role-restricted and is not added to public navigation.

## Breadcrumb candidates

Add presentation-only breadcrumbs where a real parent route exists: public collection → detail; course → track/module → lecture/quiz; workspace shell → active panel → detail view. Do not add breadcrumbs to a route that lacks a source-confirmed parent.

## Open IA decisions

The source has repeated public navigation and a central shell with hash routing. A later navigation batch should consolidate presentation and link labels while retaining each existing URL and handler. Authenticated runtime inspection is required before changing link destinations.
