# JurisCraft calculator legal source register

**Verification date:** 2026-12-10 to 2026-12-11  
**Use:** Source register for enabled calculator rules. This is not a legal opinion.

## Enabled references

### Chronological Age and general majority

The Majority Act, 1875 is identified by the official Pakistan Code civil-laws index. Sections 3–4 support the general 18-year reference, the defined 21-year guardian/Court of Wards reference, inclusion of the birth day as a whole day, and anniversary-based computation. Section 2 savings mean that the reference is not a universal eligibility rule.

Source: [1].

### Punjab Family Court fixed fee

Section 19 of the West Pakistan Family Courts Act, 1964 states the fixed fee for a plaint or memorandum of appeal under that Act. The enabled rule is restricted to Punjab, Family Court, and those two proceeding types. The UI reports PKR 15 and the rule metadata records the source and verification date.

Source: [2].

## Identified but not enabled

The official Court-Fees Act, 1870 contains distinct valuation bases and schedule material. It is not enabled as a generic percentage because current territorial application, amendments, rounding, and court-specific schedules have not been recorded in an implementation-ready verified rule.

The official Limitation Act record and PDF locator were identified. The direct PDF endpoint returned 404 during local verification, and the extracted response did not provide the complete operative schedule. No limitation article or period is hard-coded. The page accepts an explicitly verified period supplied by the user and labels the result for professional review.

## Preserved source of truth

The existing Muslim/Hanafi succession engine remains the source of truth for its documented supported case. This batch did not alter it.

[1]: https://pakistancode.gov.pk/pdffiles/administrator48b083e7f2c44e28f6eb0a73477e8297.pdf "Majority Act, 1875 official Pakistan Code PDF"
[2]: https://www.punjablaws.gov.pk/lawspdf/177.pdf "West Pakistan Family Courts Act, 1964 official Punjab Laws PDF"
[3]: https://pakistancode.gov.pk/pdffiles/administrator9d60b89fa3dd51147d677e764c8772e3.pdf "Court-Fees Act, 1870 official Pakistan Code PDF"
[4]: https://pakistancode.gov.pk/english/UY2FqaJw1-apaUY2Fqa-apab-sg-jjjjjjjjjjjjj "Pakistan Code Limitation Act record"

## Succession law-mode registry — 2026-12-11

The source-aware registry is implemented in `scripts/features/succession-rule-registry.js`. Only `muslim-hanafi-nuclear-v1` is enabled for the existing spouse/parents/sons/daughters intestate engine. Muslim Shia/Ja'fari, other Muslim fiqh schools, Christian, Hindu, Jewish, and other minority/personal-law profiles are recorded as review-only and cannot produce automated shares.

The official Pakistan Code records reviewed for architecture are the [West Pakistan Muslim Personal Law (Shariat) Application Act, 1962](https://pakistancode.gov.pk/english/UY2FqaJw1-apaUY2Fqa-apaUY2Npa5tiZw%3D%3D-sg-jjjjjjjjjjjjj), [Muslim Family Laws Ordinance, 1961](https://pakistancode.gov.pk/english/UY2FqaJw1-apaUY2Fqa-apaUY2Npa5po-sg-jjjjjjjjjjjjj), [Succession Act, 1925](https://pakistancode.gov.pk/english/UY2FqaJw2-apaUY2Fqa-ap6Z-sg-jjjjjjjjjjjjj-con-14041), and [Hindu Inheritance (Removal of Disabilities) Act, 1928](https://pakistancode.gov.pk/english/UY2FqaJw1-apaUY2Fqa-ap%2BZ-sg-jjjjjjjjjjjjj). These records establish source candidates, not complete implementation-ready school-wise inheritance tables. The registry therefore blocks unverified calculation rather than applying Hanafi rules by default.
