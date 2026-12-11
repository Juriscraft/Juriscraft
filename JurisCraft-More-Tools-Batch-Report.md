# JurisCraft additional tools batch report

**Batch:** Date and document utilities  
**Status:** Implemented and locally verified.

The shared `scripts/features/legal-calculators.js` module now includes `calculateDateInterval`, `addCalendarDays`, and `analyzeDocumentText`. The existing `legal-calculators.html` page now exposes two more tools without creating duplicate engines.

Date & Calendar Utility calculates inclusive or exclusive calendar intervals and adds or subtracts whole calendar days. It is explicitly planning arithmetic only. It does not apply holidays, court closures, statutory exclusions, extensions, or limitation rules.

Document Text Utility counts words, characters, characters without spaces, paragraphs, lines, and estimated pages using a 500-word display estimate. Text is processed locally in the browser and is not saved or uploaded by this utility.

`npm test` passed all 12 tests. The build, syntax checks, diff check, and direct utility smoke checks passed. Existing backend contracts and succession logic remain unchanged.
