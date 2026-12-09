# JurisCraft priority features QA report

**Release:** Priority implementation checkpoint, batch 1  
**Branch:** `priority/student-credentials-auth-nav-20261210`  
**Commit:** `7cd8a743117a1279bd06a4e68b7b4789bae69e3b`  
**Date:** 2026-12-10

## Passed checks

`npm ci` completed with 76 audited packages and 0 vulnerabilities. `npm run build` passed with `Juriscraft bundles built`. `npm test` passed 4 tests with 0 failures. `node --check scripts/app-main.js` passed. Focused static assertions passed for the explicit signup redirect, both verification RPCs, the QR URL helper, all public HTML navigation templates, and the absence of new migration files.

The public production route loaded the existing home shell and the sign-in route. The live database read returned three distinct active student IDs and one distinct active certificate. No fake record was inserted.

## Preview

Vercel Preview deployment: `dpl_C2h7BoqoxJmEgjQ6xX5Mpo3v8Gxm`. Preview hostname: `https://juriscraft-epvsk10yk-juriscraft.vercel.app`. The deployment was created from the controlled branch and was building at the time of this report. Production was not promoted.

## Blocked checks

Real signup email confirmation, authenticated student account, admin status transitions, reviewer/history display, ID rendering from a signed-in account, certificate print/PDF consistency, authorized PDF upload, restricted PDF access, signed-link expiry, integrated reading, text search, highlighting, mobile reader behavior, payment regression, course enrollment regression, and role-specific dashboard regression are BLOCKED because the sandbox browser did not have a real authenticated session.

## Acceptance decision

The batch is accepted for preview-only QA. It is not final priority-feature acceptance. The public navigation and signup redirect changes are implemented and tested. Student application/history, PDF reader, and authenticated administration remain open work.
