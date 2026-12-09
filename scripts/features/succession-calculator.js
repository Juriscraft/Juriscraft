// Succession calculator: pure Hanafi inheritance math and estate-item calculations.
// UI and persistence remain in app-main.js; this module has no DOM or Supabase dependency.

export const SUCC_RELATIONS = [
  ["husband","Husband"], ["wife","Wife"], ["son","Son"], ["daughter","Daughter"],
  ["father","Father"], ["mother","Mother"],
  ["full_brother","Full brother"], ["full_sister","Full sister"],
  ["consanguine_brother","Consanguine brother (same father)"], ["consanguine_sister","Consanguine sister (same father)"],
  ["uterine_brother","Uterine brother (same mother)"], ["uterine_sister","Uterine sister (same mother)"],
  ["paternal_grandfather","Paternal grandfather"], ["paternal_grandmother","Paternal grandmother"],
  ["maternal_grandmother","Maternal grandmother"],
  ["grandson","Grandson (son's son)"], ["granddaughter","Granddaughter (son's daughter)"],
  ["other","Other / not listed"],
];
export const SUCC_RELATION_LABEL = Object.fromEntries(SUCC_RELATIONS);
export const fmtPKR = (n) => "PKR " + (Number(n) || 0).toLocaleString("en-PK", { maximumFractionDigits: 0 });

// ---- Rational-fraction helpers (so shares are exact, e.g. 1/6, 2/3 — not rounded decimals) ----
function fgcd(a, b) { a = Math.abs(a); b = Math.abs(b); while (b) { [a, b] = [b, a % b]; } return a || 1; }
function freduce(f) { const g = fgcd(f.n, f.d); return { n: f.n / g, d: f.d / g }; }
function fadd(a, b) { return freduce({ n: a.n * b.d + b.n * a.d, d: a.d * b.d }); }
function fsub(a, b) { return freduce({ n: a.n * b.d - b.n * a.d, d: a.d * b.d }); }
function fmul(a, b) { return freduce({ n: a.n * b.n, d: a.d * b.d }); }
function fdiv(a, b) { return freduce({ n: a.n * b.d, d: a.d * b.n }); }
function fcmp(a, b) { return a.n * b.d - b.n * a.d; }
function fstr(f) { return f.d === 1 ? String(f.n) : `${f.n}/${f.d}`; }
function fpct(f) { return ((f.n / f.d) * 100).toFixed(2) + "%"; }

// Core Hanafi (Sunni) faraid calculator for the common "nuclear family" intestate case:
// spouse(s), father, mother, sons, daughters only. Anything outside this set (siblings,
// grandparents, grandchildren, more than one husband, etc.) is deliberately left
// is_calculable:false with a warning — this never guesses a share for a combination it
// wasn't built and checked for.
export function calcMuslimIntestate(heirsAlive) {
  const count = (rel) => heirsAlive.filter((h) => h.relation === rel).length;
  const husband = count("husband"), wives = count("wife"), sons = count("son"), daughters = count("daughter");
  const fatherCount = count("father"), motherCount = count("mother");
  const father = fatherCount > 0, mother = motherCount > 0;
  const byRel = (rel) => heirsAlive.filter((h) => h.relation === rel);
  const supported = new Set(["husband", "wife", "son", "daughter", "father", "mother"]);
  const unsupported = [...new Set(heirsAlive.filter((h) => !supported.has(h.relation)).map((h) => SUCC_RELATION_LABEL[h.relation] || h.relation))];
  const steps = [], warnings = [];
  if (unsupported.length) {
    return { is_calculable: false, shares: {}, perHeir: {}, perHeirType: {}, perHeirTypeDetail: {}, steps, warnings: [`This calculator only covers spouse, parents, sons and daughters. It also found: ${unsupported.join(", ")} — these change the calculation (exclusion rules, siblings' shares, etc.) and must be worked out manually by a qualified lawyer/scholar before relying on any figure here.`] };
  }
  if (husband > 1) return { is_calculable: false, shares: {}, perHeir: {}, perHeirType: {}, perHeirTypeDetail: {}, steps, warnings: ["More than one husband recorded for the same estate — please check the heir data."] };
  // A person has exactly one biological father and one biological mother, so more than one
  // "father" or "mother" row is a data-entry error, not a real legal configuration (unlike
  // multiple wives, which Islamic law explicitly allows up to four). Block the calculation
  // outright here — this is the primary safeguard; splitEvenly() below on the fixed share
  // is a second, defense-in-depth measure in case this guard is ever bypassed or loosened.
  if (fatherCount > 1) return { is_calculable: false, shares: {}, perHeir: {}, perHeirType: {}, perHeirTypeDetail: {}, steps, warnings: [`${fatherCount} "father" heirs were recorded for the same estate — a person has only one father. Please correct the heir data (remove the duplicate or re-check the relation selected) before calculating.`] };
  if (motherCount > 1) return { is_calculable: false, shares: {}, perHeir: {}, perHeirType: {}, perHeirTypeDetail: {}, steps, warnings: [`${motherCount} "mother" heirs were recorded for the same estate — a person has only one mother. Please correct the heir data (remove the duplicate or re-check the relation selected) before calculating.`] };

  const hasChildren = sons > 0 || daughters > 0;
  const ZERO = { n: 0, d: 1 }, ONE = { n: 1, d: 1 };
  let shares = {};
  // perHeir maps an individual heir's row id -> their own fraction, split out from
  // the grouped "shares" labels above (which describe the rule, not the individual).
  // perHeirType records what kind of entitlement produced that fraction (fixed/Qur'anic
  // vs residuary/Asaba) so it can be persisted as succession_heirs.share_type.
  // Built alongside each shares[...] assignment so these never drift apart, and then
  // adjusted in lock-step with any Radd / Awl correction applied to the group totals.
  let perHeir = {};
  let perHeirType = {};
  const spouseIds = new Set();
  const splitEvenly = (heirs, groupShare, type) => { heirs.forEach((h) => { perHeir[h.id] = fdiv(groupShare, { n: heirs.length, d: 1 }); perHeirType[h.id] = type; }); };

  let spouseShare = ZERO;
  if (husband) {
    spouseShare = hasChildren ? { n: 1, d: 4 } : { n: 1, d: 2 };
    shares["Husband"] = spouseShare;
    splitEvenly(byRel("husband"), spouseShare, "Fixed share (spouse)");
    byRel("husband").forEach((h) => spouseIds.add(h.id));
    steps.push(`Husband: ${hasChildren ? "1/4 (children present)" : "1/2 (no children)"}`);
  } else if (wives) {
    spouseShare = hasChildren ? { n: 1, d: 8 } : { n: 1, d: 4 };
    shares[`Wife/Wives (${wives}, split equally)`] = spouseShare;
    splitEvenly(byRel("wife"), spouseShare, "Fixed share (spouse)");
    byRel("wife").forEach((h) => spouseIds.add(h.id));
    steps.push(`Wife/Wives collectively: ${hasChildren ? "1/8 (children present)" : "1/4 (no children)"}`);
  }

  // Umariyyatain: spouse + both parents, no children — mother takes 1/3 of the remainder
  // after the spouse's share (not 1/3 of the whole), so she never ends up with more than
  // the father. A well-known, specific classical exception — applied narrowly here.
  const isUmariyyatain = (husband || wives > 0) && father && mother && !hasChildren;

  let motherShare = ZERO;
  if (mother) {
    if (isUmariyyatain) {
      motherShare = fmul(fsub(ONE, spouseShare), { n: 1, d: 3 });
      steps.push(`Mother (Umariyyatain exception — spouse + both parents, no children): 1/3 of the remainder after the spouse's share = ${fstr(motherShare)}`);
    } else {
      motherShare = hasChildren ? { n: 1, d: 6 } : { n: 1, d: 3 };
      steps.push(`Mother: ${hasChildren ? "1/6 (children present)" : "1/3"}`);
    }
    shares["Mother"] = motherShare;
    // splitEvenly, not a direct per-heir assignment: defense-in-depth so that if the
    // motherCount > 1 guard above is ever bypassed, the fixed share is divided among the
    // recorded "mother" rows rather than each one wrongly receiving the full share.
    splitEvenly(byRel("mother"), motherShare, "Fixed share (parent)");
  }

  let sonsResiduaryPool = sons > 0;
  if (!sonsResiduaryPool && daughters > 0) {
    const daughtersFixed = daughters === 1 ? { n: 1, d: 2 } : { n: 2, d: 3 };
    shares[daughters === 1 ? "Daughter" : `Daughters (${daughters}, split equally)`] = daughtersFixed;
    splitEvenly(byRel("daughter"), daughtersFixed, "Fixed share (child)");
    steps.push(`Daughter(s): ${daughters === 1 ? "1/2 (only one)" : "2/3 collectively (two or more), split equally"}`);
  }

  if (father && hasChildren) {
    shares["Father"] = { n: 1, d: 6 };
    // splitEvenly, not a direct per-heir assignment — same defense-in-depth as for Mother above.
    splitEvenly(byRel("father"), { n: 1, d: 6 }, "Fixed share (parent)");
    steps.push("Father: 1/6 fixed share (children present)");
  }

  let fixedTotal = ZERO;
  for (const k in shares) fixedTotal = fadd(fixedTotal, shares[k]);
  let remainder = fsub(ONE, fixedTotal);

  if (sonsResiduaryPool) {
    const units = sons * 2 + daughters;
    if (remainder.n > 0 && units > 0) {
      const perUnit = fdiv(remainder, { n: units, d: 1 });
      const perSon = fmul(perUnit, { n: 2, d: 1 });
      shares[`Son(s) (${sons}) — residuary, 2 shares each`] = perSon;
      if (daughters > 0) shares[`Daughter(s) (${daughters}) — residuary, 1 share each`] = perUnit;
      // Individual sons get 2 units each, individual daughters 1 unit each — correctly
      // splitting the 2:1 group total among the actual heir rows (the shares[...] entries
      // above describe the per-unit rate, not an aggregate, and are left untouched here).
      byRel("son").forEach((h) => { perHeir[h.id] = perSon; perHeirType[h.id] = "Residuary (Asaba) — 2:1 with daughters"; });
      byRel("daughter").forEach((h) => { perHeir[h.id] = perUnit; perHeirType[h.id] = "Residuary (Asaba) — 2:1 with sons"; });
      steps.push(`Remainder ${fstr(remainder)} divided among sons and daughters as residuaries, sons getting double (2:1).`);
      remainder = ZERO;
    }
  } else if (father && !hasChildren) {
    if (remainder.n > 0) {
      shares["Father — residuary"] = remainder; steps.push(`Father takes the remaining residue: ${fstr(remainder)}`);
      splitEvenly(byRel("father"), remainder, "Residuary (Asaba)");
      remainder = ZERO;
    }
  } else if (father && hasChildren && daughters > 0 && sons === 0) {
    if (remainder.n > 0) {
      shares["Father — additional residue"] = remainder; steps.push(`Father additionally takes the leftover residue (no son to absorb it): ${fstr(remainder)}`);
      byRel("father").forEach((h) => { perHeir[h.id] = fadd(perHeir[h.id] || ZERO, remainder); perHeirType[h.id] = "Fixed share (parent) + Residuary (Asaba)"; });
      remainder = ZERO;
    }
  }

  let raddApplied = false;
  if (remainder.n > 0) {
    const eligible = Object.keys(shares).filter((k) => !k.startsWith("Husband") && !k.startsWith("Wife"));
    let eligibleTotal = ZERO;
    eligible.forEach((k) => (eligibleTotal = fadd(eligibleTotal, shares[k])));
    if (eligibleTotal.n > 0) {
      // Every eligible group is scaled by the same factor (1 + remainder/eligibleTotal),
      // so the same factor can be applied directly to each non-spouse heir's own fraction.
      const raddFactor = fadd(ONE, fdiv(remainder, eligibleTotal));
      eligible.forEach((k) => { shares[k] = fmul(shares[k], raddFactor); });
      for (const hid in perHeir) { if (!spouseIds.has(hid)) perHeir[hid] = fmul(perHeir[hid], raddFactor); }
      steps.push(`Radd (return): the unclaimed residue ${fstr(remainder)} had no residuary heir to take it, so it was returned proportionally to the sharers present, excluding the spouse.`);
      raddApplied = true; remainder = ZERO;
    } else {
      warnings.push(`${fstr(remainder)} of the estate is left unassigned — no heir in the recognized set to absorb it. Please review manually.`);
    }
  }

  let total = ZERO;
  for (const k in shares) total = fadd(total, shares[k]);
  let awlApplied = false;
  if (fcmp(total, ONE) > 0) {
    const before = total;
    const awlFactor = fdiv(ONE, total);
    for (const k in shares) shares[k] = fmul(shares[k], awlFactor);
    // Awl scales every group's share by the same factor, spouse included — apply it
    // uniformly to every individual heir's fraction too, so the two stay consistent.
    for (const hid in perHeir) perHeir[hid] = fmul(perHeir[hid], awlFactor);
    steps.push(`Awl (proportional reduction) applied — the fixed shares totalled ${fstr(before)}, more than the whole estate, so every share was scaled down proportionally.`);
    awlApplied = true; total = ONE;
  }
  if (!Object.keys(shares).length) warnings.push("No recognized heirs were recorded as alive and not excluded — nothing to calculate.");

  // succession_heirs.share_type is restricted by a DB check constraint to the canonical
  // set 'fixed' | 'residuary' | 'excluded' | 'unresolved' (succession_heirs_share_type_check).
  // perHeirType above holds the human-readable entitlement description (e.g. "Residuary
  // (Asaba) — 2:1 with daughters", "Fixed share (parent) + Residuary (Asaba)") built up
  // alongside each perHeir assignment — that detail is preserved as perHeirTypeDetail for
  // display, while perHeirType is reduced here to the canonical value the DB will accept.
  // A description that mentions "Residuary" anywhere (including combined fixed+residuary
  // entitlements, e.g. the father's additional-residue case) is classified 'residuary';
  // everything else recorded against a heir is a plain fixed/Qur'anic share.
  const perHeirTypeDetail = perHeirType;
  const canonicalShareType = (detail) => (detail && /residuary/i.test(detail)) ? "residuary" : "fixed";
  const perHeirTypeCanonical = {};
  for (const hid in perHeirTypeDetail) perHeirTypeCanonical[hid] = canonicalShareType(perHeirTypeDetail[hid]);

  // Explicit, independent safety net: the sum of every individual heir's fraction must
  // never exceed the whole estate (1/1). Awl above is already supposed to guarantee this
  // by scaling fixed shares down to exactly 1 whenever their total would otherwise exceed
  // it, but that logic lives far above this line and could be broken by a future edit
  // without this check ever being touched. So re-derive the total directly from perHeir
  // (not from the `shares` labels, which Awl/Radd already adjust) and refuse to return a
  // calculable result if it is ever found to exceed 1 — this is checked last, after every
  // other adjustment, so nothing downstream can silently slip past it.
  let perHeirTotal = ZERO;
  for (const hid in perHeir) perHeirTotal = fadd(perHeirTotal, perHeir[hid]);
  if (fcmp(perHeirTotal, ONE) > 0) {
    return { is_calculable: false, shares: {}, perHeir: {}, perHeirType: {}, perHeirTypeDetail: {}, steps, warnings: [`Internal consistency check failed: individual heir shares summed to ${fstr(perHeirTotal)}, more than the whole estate (1). Calculation blocked — please review the heir data and report this.`] };
  }

  return { is_calculable: Object.keys(shares).length > 0 && !warnings.length, shares, perHeir, perHeirType: perHeirTypeCanonical, perHeirTypeDetail, steps, warnings, awlApplied, raddApplied };
}

// Shared estate-items math for both the detail-view display and calcAndSaveSuccession,
// so the "Net estate" figure shown to the user and the figure actually used to compute
// heir amounts are never two different calculations. Classical rule modelled here:
// wasiyyah (bequest) is capped at 1/3 of the estate AFTER debts and funeral expenses but
// BEFORE the bequest itself is deducted (bequestCapBase), and before heirs' fixed/residuary
// shares are applied. Prior gifts (hiba) made during the deceased's lifetime are already
// outside the estate being distributed now, so unlike before they are reported separately
// and are NOT subtracted from the estate that gets divided among heirs.
export function computeSuccessionEstate(items) {
  const sum = (type) => items.filter((x) => x.item_type === type).reduce((s, x) => s + (Number(x.amount) || 0), 0);
  const assets = sum("asset");
  const liabilities = sum("liability");
  const funeral = sum("funeral_expense");
  const bequests = sum("bequest");
  const priorGifts = sum("prior_gift");
  const bequestCapBase = assets - liabilities - funeral;
  const bequestCap = bequestCapBase > 0 ? bequestCapBase / 3 : 0;
  const bequestExceedsCap = bequests > bequestCap + 0.005; // small tolerance for rounding
  // What heirs actually divide: assets minus debts/funeral/bequests. Prior gifts are shown
  // for the record only (see note above) and are never subtracted here.
  const netEstate = bequestCapBase - bequests;
  return { assets, liabilities, funeral, bequests, priorGifts, bequestCapBase, bequestCap, bequestExceedsCap, netEstate };
}
