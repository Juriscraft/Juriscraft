# Phase 1 path boundaries

This phase separates ownership without moving live URL surfaces. Public HTML remains at its current root or JLSC path so existing Vercel rewrites, sitemap entries, service-worker requests and deep links continue to resolve.

- `source/`: reviewed source-of-truth content that will feed later migrations. Phase 1 adds `source/services/legal-services-catalog.json` for the 21-row Services & Practice Areas catalog.
- `generated/`: reserved for future generated reports/assets. Existing generated runtime bundles remain at their current paths during Phase 1 because `/scripts/*.bundle.js` URLs are live contracts.
- `docs/`: migration notes, audit reports and implementation decisions.
- `qa/`: route/build/test evidence. Existing QA files remain untouched; Phase 1 adds no generated evidence until validation completes.
- `scripts/`, root HTML, `styles/`, `supabase/`: remain live compatibility paths in this phase.

No protected JLSC bundle, app bundle, homepage HTML, homepage migration, Google verification file, syllabus shell, or `updated-files/index.html` is moved or edited.
