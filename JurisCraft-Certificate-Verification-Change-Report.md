# Certificate verification change report

## Implemented

The public verification view in `index.html` now contains a no-login form for a unique verification ID. The existing QR route remains `#verify/<token>`. A shareable `/verify?id=<token>` URL is routed through the existing central shell by `vercel.json`.

`scripts/app-main.js` now handles empty input, invalid whitespace-containing input, loading, not-found, RPC-error, inactive/expired, and successful states. It continues to call only `verify_student_id` and `verify_certificate` with `p_token`. Successful student ID results show the existing RPC `name` value with the label “Name on ID card”. No private profile fields are queried or displayed.

The build regenerated `scripts/app-bundle.js` from the changed source.

## Changed files

- `index.html` — public verification form and result region.
- `scripts/app-main.js` — public `/verify` and query-string routing, form submission, validation, error states, and existing ID-card name presentation.
- `scripts/app-bundle.js` — generated bundle updated by the existing build.
- `vercel.json` — `/verify` rewrite to `index.html`.
- `JurisCraft-Certificate-Verification-Checkpoint.txt` — rollback checkpoint.
- `JurisCraft-Certificate-Verification-Change-Report.md` — this report.
- `JurisCraft-Implementation-Change-Log.md` — batch record.
- `JurisCraft-Final-QA-Report.md` — QA evidence and blockers.

## Evidence

- `npm test`: 4 passed, 0 failed.
- `npm run build`: `Juriscraft bundles built`.
- `node --check scripts/app-main.js`: passed.
- `git diff --check`: passed.
- Source smoke checks: public view, form, both protected RPC calls, ID-card name label, `/verify` rewrite, and QR route all present.
- Local static server served `/index.html` with the verification form. The Python server does not emulate Vercel rewrites, so `/verify` returned 404 locally; the production rewrite is present in `vercel.json`.

## Blocked

A browser runtime screenshot could not be captured because the sandbox forwarded preview returned “This page is currently unavailable”. Live Supabase verification with a real certificate or ID record was not claimed. Responsive screenshots at 1440px, 768px, and 390px remain blocked for this feature until a working preview/browser session is available.
