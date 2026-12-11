# JurisCraft Court Fee Calculator report

**Batch:** Legal calculators continuation  
**Status:** Functional within one verified rule; unsupported combinations are blocked.

## Implemented scope

The new page is `legal-calculators.html`. The pure engine is `scripts/features/legal-calculators.js` and the function is `calculateCourtFee`. The page is linked from `legal-tools-hub.html` and the clean route `/legal-calculators` is declared in `vercel.json`.

The supported rule is the narrow Punjab Family Courts Act, 1964, section 19 rule recorded from the official Punjab Laws PDF. It returns a fixed **PKR 15** for a Punjab Family Court plaint or memorandum of appeal. The UI displays the jurisdiction, court, proceeding type, fixed-fee breakdown, source, and verification date.

The engine rejects negative valuations and returns an explicit unsupported result for other courts, jurisdictions, and proceeding types. It does not apply the historical Court-Fees Act schedule as a generic percentage. It does not calculate stamp duty, process fees, exemptions, ancillary applications, or other provincial schedules.

## Legal boundary

The official Court-Fees Act source contains multiple valuation bases and schedule material. Current territorial applicability, amendments, rounding, and court-specific rules require separate verification before additional fee rules can be enabled. The application therefore presents no invented ad-valorem result.

## Verification

`npm test` passed. The focused smoke check passed the fixed plaint rule, appeal rule, unsupported jurisdiction/court, and negative valuation case. `npm run build`, JavaScript syntax checks, and `git diff --check` passed.

## Source

[1]: https://www.punjablaws.gov.pk/lawspdf/177.pdf "West Pakistan Family Courts Act, 1964 official Punjab Laws PDF"
[2]: https://pakistancode.gov.pk/pdffiles/administrator9d60b89fa3dd51147d677e764c8772e3.pdf "Official Court-Fees Act, 1870 PDF"
