# JurisCraft Succession Calculator QA

**Batch:** Legal calculators continuation  
**Status:** Existing calculator preserved; no succession engine rewrite.

The public implementation remains in `scripts/public-succession-calc.js`. The authenticated implementation imports `scripts/features/succession-calculator.js`, which remains the source of truth. Existing tests continue to cover Umariyyatain shares, child distribution and canonical share types, unsupported or duplicate parents, distributable estate, and the one-third bequest cap.

The new calculator batch did not change succession tables, RLS, RPCs, authentication, storage, save/history logic, or existing heir rules. The complete inventory records the supported spouse/parents/sons/daughters Hanafi intestate scope and its manual-review boundary.

`npm test` passed all 10 tests, including the existing four succession tests. Authenticated save/history and role-gated workflows remain dependent on a controlled signed-in fixture and are not claimed as browser-verified here.
