# JurisCraft Age Calculator report

**Batch:** Legal calculators continuation  
**Status:** Functional chronological calculator with a separately labelled statutory-majority reference.

## Implemented scope

The new page is `legal-calculators.html`. The pure engine is `scripts/features/legal-calculators.js`, using `calculateChronologicalAge` and `calculateMajorityReference`.

The calculator accepts date of birth and today or a selected as-of date. It returns years, months, days, total days, and the anniversary date used. It rejects invalid dates and an as-of date before birth. Date arithmetic uses UTC dates, validates calendar dates, handles leap years, and clamps anniversary days to the last day of the target month.

The Majority Act reference is separate from chronological age. It displays the general 18-year reference or the defined 21-year guardian/Court of Wards reference, including the derived date and source warning. It does not determine eligibility for marriage, education, employment, licensing, litigation, or another legal purpose.

## Verification

Tests cover month-end arithmetic, invalid chronology, a 29 February birth, and the 18/21-year reference split. The local page smoke check passed. `npm test`, `npm run build`, syntax checks, and `git diff --check` passed.

## Source

[1]: https://pakistancode.gov.pk/pdffiles/administrator48b083e7f2c44e28f6eb0a73477e8297.pdf "Majority Act, 1875 official Pakistan Code PDF"
