// Source-aware succession rule registry.
// This registry is intentionally metadata-first: a mode is calculable only when its
// Pakistani source basis, territorial scope, and verified rule implementation are all
// recorded. Do not add a calculator function by label alone.

export const SUCCESSION_RULE_MODES = Object.freeze([
  {
    id: "muslim-hanafi-nuclear-v1",
    family: "Muslim",
    label: "Muslim — Hanafi/Sunni (verified current engine)",
    shortLabel: "Muslim — Hanafi/Sunni",
    status: "enabled",
    calculable: true,
    entryTypes: ["intestate"],
    scope: "Pakistan; documented nuclear-family configuration only",
    engine: "calcMuslimIntestate",
    ruleSetVersion: "hanafi-nuclear-v1",
    sourceRefs: ["shariat-application-act-1962", "muslim-family-laws-ordinance-1961"],
    boundary: "Spouse, parents, sons and daughters only; unsupported relations remain blocked.",
  },
  {
    id: "muslim-shia-ja-fari",
    family: "Muslim",
    label: "Muslim — Shia / Ja'fari",
    shortLabel: "Muslim — Shia / Ja'fari",
    status: "review",
    calculable: false,
    entryTypes: ["intestate"],
    scope: "Pakistan; school-specific rule set not yet enabled",
    engine: null,
    sourceRefs: ["shariat-application-act-1962"],
    boundary: "No automated shares until a complete, verified Pakistani rule register is implemented.",
  },
  {
    id: "muslim-other-school",
    family: "Muslim",
    label: "Muslim — Other fiqh school",
    shortLabel: "Muslim — Other fiqh school",
    status: "review",
    calculable: false,
    entryTypes: ["intestate"],
    scope: "Pakistan; school and rule basis must be confirmed",
    engine: null,
    sourceRefs: ["shariat-application-act-1962"],
    boundary: "The application must not apply Hanafi shares to another Muslim school by default.",
  },
  {
    id: "christian-succession-act-review",
    family: "Christian",
    label: "Christian personal law",
    shortLabel: "Christian",
    status: "review",
    calculable: false,
    entryTypes: ["intestate", "testate", "certificate_probate", "estate_administration"],
    scope: "Pakistan; Succession Act applicability and exceptions require case-specific verification",
    engine: null,
    sourceRefs: ["succession-act-1925"],
    boundary: "The official Act record alone is not an implementation-ready complete calculator rule set.",
  },
  {
    id: "hindu-personal-law-review",
    family: "Hindu",
    label: "Hindu personal law",
    shortLabel: "Hindu",
    status: "review",
    calculable: false,
    entryTypes: ["intestate", "testate"],
    scope: "Pakistan; complete applicable inheritance rules and amendments require verification",
    engine: null,
    sourceRefs: ["hindu-inheritance-disabilities-act-1928"],
    boundary: "The identified 1928 Act addresses disabilities and is not a complete Hindu inheritance calculator.",
  },
  {
    id: "jewish-personal-law-review",
    family: "Jewish",
    label: "Jewish personal law",
    shortLabel: "Jewish",
    status: "review",
    calculable: false,
    entryTypes: ["intestate", "testate"],
    scope: "Pakistan; no verified implementation-ready Pakistani source register recorded",
    engine: null,
    sourceRefs: [],
    boundary: "No automated result is available without a verified Pakistani legal basis and applicable rules.",
  },
  {
    id: "other-minority-law-review",
    family: "Other minority / personal-law system",
    label: "Other minority / personal-law system",
    shortLabel: "Other minority system",
    status: "review",
    calculable: false,
    entryTypes: ["intestate", "testate"],
    scope: "Pakistan; law and jurisdiction must be established first",
    engine: null,
    sourceRefs: [],
    boundary: "Use professional review until the applicable Pakistani source and rule set are recorded.",
  },
]);

export const SUCCESSION_SOURCE_REGISTER = Object.freeze({
  "shariat-application-act-1962": {
    title: "West Pakistan Muslim Personal Law (Shariat) Application Act, 1962",
    url: "https://pakistancode.gov.pk/english/UY2FqaJw1-apaUY2Fqa-apaUY2Npa5tiZw%3D%3D-sg-jjjjjjjjjjjjj",
    verifiedOn: "2026-12-11",
    note: "Official Pakistan Code record identified; complete school-wise calculator rules are not inferred from the page record.",
  },
  "muslim-family-laws-ordinance-1961": {
    title: "Muslim Family Laws Ordinance, 1961",
    url: "https://pakistancode.gov.pk/english/UY2FqaJw1-apaUY2Fqa-apaUY2Npa5po-sg-jjjjjjjjjjjjj",
    verifiedOn: "2026-12-11",
    note: "Official Pakistan Code record identified; it does not by itself provide a complete fiqh-school inheritance calculator.",
  },
  "succession-act-1925": {
    title: "Succession Act, 1925",
    url: "https://pakistancode.gov.pk/english/UY2FqaJw2-apaUY2Fqa-ap6Z-sg-jjjjjjjjjjjjj-con-14041",
    verifiedOn: "2026-12-11",
    note: "Official Pakistan Code record identified; applicability and exceptions require case-specific rule verification.",
  },
  "hindu-inheritance-disabilities-act-1928": {
    title: "Hindu Inheritance (Removal of Disabilities) Act, 1928",
    url: "https://pakistancode.gov.pk/english/UY2FqaJw1-apaUY2Fqa-ap%2BZ-sg-jjjjjjjjjjjjj",
    verifiedOn: "2026-12-11",
    note: "Official Pakistan Code record identified; this is not treated as a complete Hindu inheritance rule set.",
  },
});

export function getSuccessionRuleMode(modeId) {
  return SUCCESSION_RULE_MODES.find((mode) => mode.id === modeId) || null;
}

export function isCalculableSuccessionMode(modeId, entryType = "intestate") {
  const mode = getSuccessionRuleMode(modeId);
  return Boolean(mode && mode.calculable && mode.status === "enabled" && mode.entryTypes.includes(entryType));
}

export function getDefaultSuccessionRuleMode() {
  return SUCCESSION_RULE_MODES.find((mode) => mode.status === "enabled") || null;
}
