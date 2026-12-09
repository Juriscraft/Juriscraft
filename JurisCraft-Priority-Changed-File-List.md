# JurisCraft priority checkpoint changed-file list

## Source and generated files

The batch changed `scripts/app-main.js` to add the explicit signup email confirmation redirect and rebuilt `scripts/app-bundle.js`. It updated 31 existing public HTML templates so their existing navigation includes `/pricing` and `/faqs` before `/contact`. No route IDs or menu event handlers were replaced.

## Documentation files

The batch added the priority audit notes, backend implementation matrix, student verification implementation, ID and certificate system report, certificate design system, backend status management report, PDF document management and reader report, database and storage change report, priority QA report, and this changed-file list. It appended the batch record to `JurisCraft-Implementation-Change-Log.md`.

## Preserved files and systems

No Supabase migration was added. No database schema, record, RPC, RLS policy, storage bucket, storage policy, payment flow, enrollment rule, role rule, course-access rule, or production deployment was changed.

## Source control

Branch: `priority/student-credentials-auth-nav-20261210`. Commit: `7cd8a743117a1279bd06a4e68b7b4789bae69e3b` for the implementation batch. Documentation changes are prepared for the next controlled commit.
