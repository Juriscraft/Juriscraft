# JurisCraft succession law-mode architecture report

**Release:** Legal Library consolidation and succession design batch
**Verification date:** 2026-12-11
**Authoritative source:** `/home/ubuntu/Juriscraft`

## Release result

JurisCraft now presents one consolidated Legal Library dropdown across the existing public navigation variants. The public Succession & Inheritance calculator has a law-profile selector and a source-aware review gate. The existing Hanafi/Sunni nuclear-family calculation remains the only enabled automated mode.

## Law-mode registry

The new registry is `scripts/features/succession-rule-registry.js`. Each mode records its family, status, entry types, territorial scope, engine binding, source references, and calculation boundary.

The enabled mode is:

- `muslim-hanafi-nuclear-v1` — Muslim, Hanafi/Sunni, intestate, spouse/parents/sons/daughters only.

The following modes are listed separately and remain review-only:

- Muslim — Shia / Ja'fari.
- Muslim — Other fiqh school.
- Christian personal law.
- Hindu personal law.
- Jewish personal law.
- Other minority / personal-law system.

Review-only modes cannot produce an estimate. The UI shows the recorded boundary and requires professional review. The selector does not silently route another school or community through the Hanafi engine.

## Source boundary

The registry records the official Pakistan Code pages for the West Pakistan Muslim Personal Law (Shariat) Application Act, 1962; the Muslim Family Laws Ordinance, 1961; the Succession Act, 1925; and the Hindu Inheritance (Removal of Disabilities) Act, 1928.

The official records identify the statutes and expose PDF links, but the extracted page text does not provide a complete implementation-ready set of school-specific Muslim inheritance tables or complete Hindu, Christian, Jewish, and other minority calculator rules. Those profiles therefore remain blocked. No Jewish-specific Pakistani inheritance rule was added because no verified implementation-ready source was recorded in this batch.

## Interface changes

The public calculator now separates:

1. Law profile and fiqh-school selection.
2. Estate basis.
3. Spouse facts.
4. Parent facts.
5. Child facts.
6. Calculation output and steps.
7. Review-only warnings and professional review boundary.

The authenticated Supabase schema, RPCs, records, RLS, authentication, payments, course access, and succession persistence contracts were not changed.

## Consolidated Legal Library menu

Existing public navigation pages now expose the same menu destinations:

- Legal Tools Hub.
- Legal Calculators.
- Succession & Inheritance.
- Court Fee.
- Limitation Review.
- Age Calculator.
- Date & Calendar Utility.
- Document Text Utility.
- Matter Desk.
- ICT Court References.
- Legal Research.
- Quick References.
- Research & Drafting Workflows.
- Community Digest.
- Statutes, Judgments & Citations, Glossary, and References.

Existing links were preserved. The authenticated sidebar remains an application panel group and was not replaced with public-page links.

## Verification

- `npm test` — 13 passed, 0 failed.
- `node --check scripts/public-succession-calc.js` — passed after the option-attribute fix.
- `node --check scripts/features/succession-rule-registry.js` — passed.
- `npm run build` — passed.
- `git diff --check` — passed.
- Static navigation assertions — passed for all 30 public HTML variants inspected.

## Blocked workflows

Authenticated Supabase calculation writes were not exercised because that would require a controlled authenticated fixture and would modify persistent case data. Existing RPC names and payload contracts were preserved. Vercel production was not changed.

## Changed files

- `scripts/features/succession-rule-registry.js`
- `scripts/public-succession-calc.js`
- `styles/public-tools.css`
- `tests/succession-calculator.test.js`
- Existing public HTML navigation shells, including `index.html`, FAQ/pricing variants, and the Legal Tools Hub.
