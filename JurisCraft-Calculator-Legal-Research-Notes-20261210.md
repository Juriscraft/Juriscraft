# JurisCraft Calculator Legal Research Notes — 2026-12-10

This note records the official-source findings collected before calculator implementation. It is an evidence register, not a legal opinion. Pakistan Code itself warns that its materials are under review and that the original Gazette notification should be consulted where there is doubt.

## Official sources reviewed

1. **Pakistan Code civil-laws index** — identifies the federal statutes and metadata:
   - Court-Fees Act, 1870, Act VII of 1870, promulgation date 11 March 1870.
   - Limitation Act, 1908, Act IX of 1908, promulgation date 7 August 1908.
   - Majority Act, 1875, Act IX of 1875, promulgation date 2 March 1875.
   URL: https://pakistancode.gov.pk/english/LGu0xVD-apaUY2Fqa-aw%3D%3D&action=primary&catid=2

2. **Pakistan Code Court-Fees Act record** — official Ministry of Law and Justice record with a downloadable PDF and a disclaimer that the online material is under review.
   URL: https://pakistancode.gov.pk/alpha/UY2FqaJw1-apaUY2Fqa-apaUY2FqZps%3D-sg-jjjjjjjjjjjjj
   Direct PDF exposed by the official page: https://pakistancode.gov.pk/pdffiles/administrator9d60b89fa3dd51147d677e764c8772e3.pdf

3. **Pakistan Code Limitation Act record** — official Ministry of Law and Justice statute record.
   URL: https://pakistancode.gov.pk/english/UY2FqaJw1-apaUY2Fqa-apab-sg-jjjjjjjjjjjjj
   The civil-laws index confirms the Act and its metadata, but the text endpoint did not expose the full schedule in the extraction response. No limitation schedule will be hard-coded until the official text/PDF and applicable provincial amendments are verified.

4. **Pakistan Code Majority Act record** — official Ministry of Law and Justice record. The page exposes a downloadable PDF and states that the online material is under review.
   URL: https://pakistancode.gov.pk/english/UY2FqaJw1-apaUY2Fqa-bJo%3D-sg-jjjjjjjjjjjjj
   Direct PDF exposed by the official page: https://pakistancode.gov.pk/pdffiles/administrator48b083e7f2c44e28f6eb0a73477e8297.pdf

5. **Punjab Laws — West Pakistan Family Courts Act, 1964 (official Punjab Laws PDF)** — section 19 states that, notwithstanding the Court Fees Act, the court fee on any plaint or memorandum of appeal under the Act is rupees fifteen for any kind of suit or appeal. The PDF also includes amendment footnotes. This is a narrowly supported fixed-fee rule and must not be generalized to other jurisdictions or court types.
   URL: https://www.punjablaws.gov.pk/lawspdf/177.pdf

## Safe implementation boundary

- The application currently has no dedicated Court Fee, Limitation, or Age calculator. `ict-tools.html` is a verified-reference browser with a guarded illustrative computation, not a complete calculator.
- Court-fee implementation must begin with explicitly supported rules only. The first safely supported case can be a Punjab Family Court plaint/appeal fixed fee of PKR 15, with jurisdiction, court, proceeding type, source, and verification date displayed. Generic ad-valorem or provincial schedules must remain unavailable until the official schedule and amendments are verified.
- Limitation implementation must use a rule registry and refuse to calculate when jurisdiction, provision, period, or statutory treatment is not explicitly verified. It must not infer a generic period or silently apply exclusions/extensions.
- Age implementation can be a jurisdiction-neutral chronological date engine. A legal-majority reference may be displayed separately and clearly labeled as a legal rule, not an eligibility determination. No program or profession eligibility should be asserted without its own verified source.
- The existing succession calculator remains the source of truth and must not be rewritten as part of this research pass.

## Current research limitations

The extracted Pakistan Code pages expose authoritative statute records and official PDF links, but not every operative schedule or amendment in the text response. Before enabling additional legal rules, the exact PDF/Gazette text, territorial applicability, amendments, effective dates, and any court-specific practice directions must be verified and recorded. Unsupported paths should show “No verified rule available — professional review required,” not an invented result.

## Additional verified PDF findings

6. **Court-Fees Act PDF provisions** — the official PDF exposes section 6 (documents in Mufassal courts/public offices) and section 7 computation categories. Section 7 distinguishes money claims by amount claimed; maintenance/annuities by ten times one year's amount; movable property by market value; declaratory/consequential relief, injunction, easements, and accounts by the value placed on the relief; and possession of land/houses/gardens using separate statutory valuation formulas. The PDF also contains a tabular ad-valorem schedule with rupee/anna/paisa historical entries. This confirms that a single generic percentage is unsafe and that a modern jurisdiction-specific schedule/rounding treatment must be separately verified before use.
   Direct PDF: https://pakistancode.gov.pk/pdffiles/administrator9d60b89fa3dd51147d677e764c8772e3.pdf

7. **Majority Act PDF provisions** — section 3 provides the general rule that a person domiciled in Pakistan reaches majority at completion of eighteen years, but a person within the statutory court-appointed guardian/Court of Wards situation reaches majority at twenty-one. Section 4 says the birth day is included as a whole day and majority occurs at the beginning of the eighteenth or twenty-first anniversary. The Act's section 2 savings preserve capacity questions concerning marriage, dower, divorce, adoption, and religious usages; therefore a chronological age result must not be presented as universal legal eligibility.
   Direct PDF: https://pakistancode.gov.pk/pdffiles/administrator48b083e7f2c44e28f6eb0a73477e8297.pdf

8. **Limitation Act PDF locator** — the official Limitation Act page exposes the PDF used for subsequent extraction:
   Direct PDF: https://pakistancode.gov.pk/pdffiles/administrator3294e35255f255ea96b3356091fb484.pdf
