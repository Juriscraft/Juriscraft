# Archived legacy scripts

Moved out of `scripts/` during the services/cleanup pass. A repo-wide search
(HTML, JS, MJS, `sw.js`, `vercel.json`, tests, build scripts) found **no
references** to either file, so neither is loaded by any public page nor by the
build.

| File | Why archived |
| --- | --- |
| `practice-areas-data.js` | Static practice-area data superseded by the `public.legal_services` catalog. |
| `syllabus-router-patch.js` | Old syllabus routing patch, no longer loaded (`syllabus-shell.html` is untouched). |

Archived, not deleted: restore with `git mv archive/legacy-scripts/<file> scripts/`
if anything unexpected depends on them. Safe to delete permanently after a
release cycle with no regressions.
