# JurisCraft Limitation Calculator report

**Batch:** Legal calculators continuation  
**Status:** Guarded review tool; no statutory period is prefilled.

## Implemented scope

The new page is `legal-calculators.html`. The pure engine is `scripts/features/legal-calculators.js` and the function is `calculateLimitation`.

The form requires jurisdiction, provision, cause-of-action date, and a whole-number period supplied by the user from an explicitly verified source. It calculates the date obtained from those supplied inputs and can compare an optional filing date. It displays the inputs, starting date, period, derived date, and review warning.

The engine rejects incomplete and invalid values. It does not infer a generic period. It does not silently apply exclusions, extensions, disability, acknowledgement, appeal rules, holidays, amendments, or provincial practice directions.

## Legal boundary

The official Limitation Act record and PDF locator were identified, but the direct PDF endpoint returned 404 during local verification and the extracted web response did not expose the full operative schedule. No article or period is therefore hard-coded. The tool remains review-only until the applicable official schedule and amendments are accessible and verified.

## Verification

Unit tests cover missing periods, valid supplied periods, derived dates, and filing-date comparison. `npm test`, `npm run build`, syntax checks, and `git diff --check` passed.

## Source

[1]: https://pakistancode.gov.pk/english/UY2FqaJw1-apaUY2Fqa-apab-sg-jjjjjjjjjjjjj "Pakistan Code Limitation Act record"
[2]: https://pakistancode.gov.pk/pdffiles/administrator3294e35255f255ea96b3356091fb4844.pdf "Limitation Act PDF locator exposed by Pakistan Code"
