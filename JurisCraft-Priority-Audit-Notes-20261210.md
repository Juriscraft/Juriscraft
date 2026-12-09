# JurisCraft priority audit notes — 2026-12-10

## Authoritative resources
- GitHub: `Juriscraft/Juriscraft`, branch `main`, HEAD `c0c55e5c2ecb7444453649aa4bbdbc79b4b2123d`.
- Supabase: project `uvldpkeomlzzhivfvkef`, `ACTIVE_HEALTHY`, `Juriscraft's Project`, region `ap-southeast-1`.
- Vercel: project `juriscraft`, ID `prj_MYtcuMt1SQgJ7QNeWlRhndxfrKHr`, team `team_5sqxkfdCdPqx2YErpDcsbXjk`.
- Latest production deployment: `dpl_EwKir7zaGgpwX8XRfUNW8nED8Bj5`, hostname `juriscraft-f46wbnhid-juriscraft.vercel.app`, commit `c0c55e5c2ecb7444453649aa4bbdbc79b4b2123d`, state READY.

## Baseline and rollback
- `npm test`: PASS, 4 tests, 0 failures.
- `npm run build`: BLOCKED in sandbox because `esbuild` is not installed; package-lock exists.
- Untouched rollback ZIP: `/home/ubuntu/Juriscraft-checkpoints/Juriscraft-prepriority-20261210.zip`.
- Rollback ZIP SHA-256: `be8cf50552bb8b67a9dfedeaa8060d7fedb09c13f60198c9bca9290aca912b16`.
- Working tree was clean at checkpoint creation.

## Live credential schema and security
- `public.student_ids`: `id`, `user_id`, `organization_id`, `card_type`, `id_number`, `photo_url`, `issued_at`, `valid_until`, `status`, `issued_by`, `verify_token`, `created_at`.
- `public.certificates`: `id`, `user_id`, `organization_id`, `certificate_type`, `course_id`, `title`, `certificate_number`, `issued_at`, `issued_by`, `source_quiz_attempt_id`, `pdf_storage_path`, `status`, `verify_token`, `created_at`, `webinar_id`, `description`, `image_url`.
- `public.student_id_audit`: `id`, `table_name`, `record_id`, `action`, `performed_by`, `note`, `created_at`.
- Unique indexes already exist on `student_ids.id_number`, `student_ids.verify_token`, `certificates.certificate_number`, and `certificates.verify_token`; also one open student ID per `(user_id, card_type)` for `active` or `pending_approval`.
- Duplicate audit query returned no duplicate values.
- Live audit rows currently contain three student-ID issuance rows and one certificate issuance row; some student-ID trigger entries have `performed_by` null because they were issued by a security-definer trigger without an authenticated caller.
- Existing public RPCs: `verify_student_id(p_token text)` returns `id_number`, `card_type`, `status`, `issued_at`, `valid_until`, `name`, `verify_token`; `verify_certificate(p_token text)` returns `certificate_number`, `title`, `status`, `issued_at`, `name`, `verify_token`.
- Existing certificate auto-issue triggers issue on completed enrollment, passed course-final quiz (75%), and webinar attendance. Existing `certificates.status` is text with current workflow values to be verified from constraints/data; do not invent new status values.
- Existing status/workflow hardening migrations include `allow_pending_approval_student_ids_status`, `harden_public_verification_rpc`, `tighten_student_id_audit_read_to_admin_only`, `add_admin_user_management_controls`, and payment/course-access hardening through `20261208142650`.

## Live storage and document contracts
- Existing buckets/policies include private `lecture-notes-files` with enrolled/access-authorized student select and teacher/admin writes, private owner/admin `documents`, private owner/admin `course-payment-receipts`, private `case-documents`, private `assignment-files`, public `site-assets`, public `homepage-gallery`, private `student-photos`, and `certificates` admin-only storage policies.
- `public.lecture_notes` supports `storage_path`, `body_html`, `content_json`, `file_name`, `file_type`, `file_size_bytes`, `category_id`, `status`, `course_id`, and `unit_id`; `private.lecture_note_is_accessible()` enforces course/webinar/role/batch access.
- `public.uploaded_documents` is owner/admin scoped and supports `file_name`, `storage_path`, and `status` enum `uploaded|processing|analyzed|failed`.
- `public.library_notes` and `public.notes` are owner-scoped/private-capable annotation tables. `notes` RLS allows private notes to their author/admin; `library_notes` is owner-only.

## Vercel/auth configuration findings
- Vercel project SSO protection is enabled for non-custom deployments; production custom domains are not password-protected.
- Vercel env inspection showed Supabase URL/anon/publishable variables only targeted to production in the returned records; no preview-targeted Supabase variables were visible. This is a likely preview-auth configuration risk and must be fixed or explicitly documented before preview testing.
- Source auth uses `signInWithPassword`, `signUp` with metadata, Google OAuth redirect based on current origin/path/hash, `getSession()`, and `onAuthStateChange`. Signup currently lacks explicit `emailRedirectTo`.
- Existing SPA public route is `#verify/<token>`; existing route aliases include `/pricing` and `/faqs`.

## Preservation rules
- Do not rebuild or replace the app.
- Prefer additive migrations only after exact live data/policy review.
- Keep student verification separate from lawyer/teacher verification.
- Do not claim authenticated or PDF reader success without real sessions; mark blocked tests explicitly.
