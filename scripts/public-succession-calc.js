// Public, no-login Muslim (Hanafi) intestate succession calculator.
// Ported from the workspace's calcMuslimIntestate() (scripts/app-main.js) — same rules,
// same fraction math — but operating on plain counts entered by a visitor instead of
// saved succession_heirs rows, and computing nothing server-side (no case is created,
// nothing is written to Supabase). Visibility is controlled by the admin's
// "Library & Tools Visibility" setting (site_settings.tools_public_succession); when off,
// the form is replaced with a short notice instead of being removed from the page, so a
// direct link to /services#succession still tells the visitor why it isn't there.
import "/scripts/jc-supabase.js";
import { SUCCESSION_RULE_MODES, getDefaultSuccessionRuleMode, getSuccessionRuleMode, isCalculableSuccessionMode } from "/scripts/features/succession-rule-registry.js";

const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtPKR = (n) => "PKR " + (Number(n) || 0).toLocaleString("en-PK", { maximumFractionDigits: 0 });

// ---- Rational-fraction helpers ----
function fgcd(a, b) { a = Math.abs(a); b = Math.abs(b); while (b) { [a, b] = [b, a % b]; } return a || 1; }
function freduce(f) { const g = fgcd(f.n, f.d); return { n: f.n / g, d: f.d / g }; }
function fadd(a, b) { return freduce({ n: a.n * b.d + b.n * a.d, d: a.d * b.d }); }
function fsub(a, b) { return freduce({ n: a.n * b.d - b.n * a.d, d: a.d * b.d }); }
function fmul(a, b) { return freduce({ n: a.n * b.n, d: a.d * b.d }); }
function fdiv(a, b) { return freduce({ n: a.n * b.d, d: a.d * b.n }); }
function fcmp(a, b) { return a.n * b.d - b.n * a.d; }
function fstr(f) { return f.d === 1 ? String(f.n) : `${f.n}/${f.d}`; }

const RELATION_LABEL = { husband: "Husband", wife: "Wife", son: "Son", daughter: "Daughter", father: "Father", mother: "Mother" };

// Same core Hanafi (Sunni) nuclear-family calculation as the workspace version — spouse(s),
// father, mother, sons, daughters only. Anything else is out of scope here too.
function calcMuslimIntestate(heirsAlive) {
  const count = (rel) => heirsAlive.filter((h) => h.relation === rel).length;
  const husband = count("husband"), wives = count("wife"), sons = count("son"), daughters = count("daughter");
  const father = count("father") > 0, mother = count("mother") > 0;
  const byRel = (rel) => heirsAlive.filter((h) => h.relation === rel);
  const steps = [], warnings = [];
  if (husband > 1) return { is_calculable: false, shares: {}, perHeir: {}, perHeirTypeDetail: {}, steps, warnings: ["Only one husband can be recorded for the same estate."] };

  const hasChildren = sons > 0 || daughters > 0;
  const ZERO = { n: 0, d: 1 }, ONE = { n: 1, d: 1 };
  let shares = {}, perHeir = {}, perHeirTypeDetail = {};
  const spouseIds = new Set();
  const splitEvenly = (heirs, groupShare, type) => { heirs.forEach((h) => { perHeir[h.id] = fdiv(groupShare, { n: heirs.length, d: 1 }); perHeirTypeDetail[h.id] = type; }); };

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
    splitEvenly(byRel("mother"), motherShare, "Fixed share (parent)");
  }

  if (!sons && daughters > 0) {
    const daughtersFixed = daughters === 1 ? { n: 1, d: 2 } : { n: 2, d: 3 };
    shares[daughters === 1 ? "Daughter" : `Daughters (${daughters}, split equally)`] = daughtersFixed;
    splitEvenly(byRel("daughter"), daughtersFixed, "Fixed share (child)");
    steps.push(`Daughter(s): ${daughters === 1 ? "1/2 (only one)" : "2/3 collectively (two or more), split equally"}`);
  }

  if (father && hasChildren) {
    shares["Father"] = { n: 1, d: 6 };
    splitEvenly(byRel("father"), { n: 1, d: 6 }, "Fixed share (parent)");
  }

  let total = ZERO;
  for (const k in shares) total = fadd(total, shares[k]);
  let remainder = fsub(ONE, total);
  if (fcmp(remainder, ZERO) < 0) remainder = ZERO;

  if (sons > 0) {
    const units = sons * 2 + daughters;
    if (remainder.n > 0 && units > 0) {
      const perUnit = fdiv(remainder, { n: units, d: 1 });
      const perSon = fmul(perUnit, { n: 2, d: 1 });
      shares[`Son(s) (${sons}) — residuary, 2 shares each`] = perSon;
      if (daughters > 0) shares[`Daughter(s) (${daughters}) — residuary, 1 share each`] = perUnit;
      byRel("son").forEach((h) => { perHeir[h.id] = perSon; perHeirTypeDetail[h.id] = "Residuary (Asaba) — 2:1 with daughters"; });
      byRel("daughter").forEach((h) => { perHeir[h.id] = perUnit; perHeirTypeDetail[h.id] = "Residuary (Asaba) — 2:1 with sons"; });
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
      byRel("father").forEach((h) => { perHeir[h.id] = fadd(perHeir[h.id] || ZERO, remainder); perHeirTypeDetail[h.id] = "Fixed share (parent) + Residuary (Asaba)"; });
      remainder = ZERO;
    }
  }

  if (remainder.n > 0) {
    const eligible = Object.keys(shares).filter((k) => !k.startsWith("Husband") && !k.startsWith("Wife"));
    let eligibleTotal = ZERO;
    eligible.forEach((k) => (eligibleTotal = fadd(eligibleTotal, shares[k])));
    if (eligibleTotal.n > 0) {
      const raddFactor = fadd(ONE, fdiv(remainder, eligibleTotal));
      eligible.forEach((k) => { shares[k] = fmul(shares[k], raddFactor); });
      for (const hid in perHeir) { if (!spouseIds.has(hid)) perHeir[hid] = fmul(perHeir[hid], raddFactor); }
      steps.push(`Radd (return): the unclaimed residue ${fstr(remainder)} had no residuary heir to take it, so it was returned proportionally to the sharers present, excluding the spouse.`);
      remainder = ZERO;
    } else if (Object.keys(shares).length) {
      warnings.push(`${fstr(remainder)} of the estate is left unassigned — no heir in the recognized set to absorb it. Please review manually.`);
    }
  }

  total = ZERO; for (const k in shares) total = fadd(total, shares[k]);
  if (fcmp(total, ONE) > 0) {
    const before = total, awlFactor = fdiv(ONE, total);
    for (const k in shares) shares[k] = fmul(shares[k], awlFactor);
    for (const hid in perHeir) perHeir[hid] = fmul(perHeir[hid], awlFactor);
    steps.push(`Awl (proportional reduction) applied — the fixed shares totalled ${fstr(before)}, more than the whole estate, so every share was scaled down proportionally.`);
  }
  if (!Object.keys(shares).length) warnings.push("No recognized heirs were entered — nothing to calculate.");

  let perHeirTotal = ZERO;
  for (const hid in perHeir) perHeirTotal = fadd(perHeirTotal, perHeir[hid]);
  if (fcmp(perHeirTotal, ONE) > 0) {
    return { is_calculable: false, shares: {}, perHeir: {}, perHeirTypeDetail: {}, steps, warnings: ["Internal consistency check failed — please review the entered heirs."] };
  }

  return { is_calculable: Object.keys(shares).length > 0 && !warnings.length, shares, perHeir, perHeirTypeDetail, steps, warnings };
}

function readHeirsFromForm() {
  const heirs = [];
  const husband = document.getElementById("psc-husband")?.checked;
  const wives = Math.min(4, Math.max(0, Number(document.getElementById("psc-wives")?.value) || 0));
  const father = document.getElementById("psc-father")?.checked;
  const mother = document.getElementById("psc-mother")?.checked;
  const sons = Math.max(0, Number(document.getElementById("psc-sons")?.value) || 0);
  const daughters = Math.max(0, Number(document.getElementById("psc-daughters")?.value) || 0);
  if (husband) heirs.push({ id: "sp", relation: "husband" });
  else for (let i = 0; i < wives; i++) heirs.push({ id: "w" + i, relation: "wife" });
  if (father) heirs.push({ id: "f", relation: "father" });
  if (mother) heirs.push({ id: "m", relation: "mother" });
  for (let i = 0; i < sons; i++) heirs.push({ id: "s" + i, relation: "son" });
  for (let i = 0; i < daughters; i++) heirs.push({ id: "d" + i, relation: "daughter" });
  return heirs;
}

function runCalculator() {
  const out = document.getElementById("psc-result");
  const modeId = document.getElementById("psc-law-mode")?.value || getDefaultSuccessionRuleMode()?.id;
  const mode = getSuccessionRuleMode(modeId);
  const netEstate = Number(document.getElementById("psc-estate")?.value) || 0;
  const heirs = readHeirsFromForm();
  if (!mode || !isCalculableSuccessionMode(modeId, "intestate")) {
    out.innerHTML = `<div class="jc-psc-review"><strong>Manual professional review required</strong><p>${esc(mode?.boundary || "No verified automated rule is available for this selection.")}</p><p class="jc-psc-note">The selected law profile is kept separate from the active Hanafi/Sunni engine. No share is estimated.</p></div>`;
    return;
  }
  if (!heirs.length) { out.innerHTML = `<p style="color:var(--danger,#b00)">Add at least one heir before calculating.</p>`; return; }

  const unsupportedNote = `<p class="jc-psc-note">Active rule profile: ${esc(mode.shortLabel)}. This calculator covers only spouse, parents, sons and daughters. Siblings, grandparents, grandchildren, a will, or another personal-law profile need a lawyer's manual review.</p>`;
  const result = calcMuslimIntestate(heirs);
  if (!result.is_calculable) {
    out.innerHTML = `<div class="jc-psc-warn">${(result.warnings.length ? result.warnings.map((w) => `<p>${esc(w)}</p>`).join("") : "")}</div>` + unsupportedNote;
    return;
  }
  const rows = Object.entries(result.shares).map(([label, f]) => `<tr><td>${esc(label)}</td><td>${esc(fstr(f))}</td><td>${((f.n / f.d) * 100).toFixed(2)}%</td>${netEstate ? `<td>${fmtPKR((f.n / f.d) * netEstate)}</td>` : ""}</tr>`).join("");
  out.innerHTML = `
    <table class="jc-psc-table">
      <thead><tr><th>Heir</th><th>Share</th><th>%</th>${netEstate ? "<th>Amount</th>" : ""}</tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <details class="jc-psc-steps"><summary>Calculation steps</summary><ol>${result.steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol></details>
    ${unsupportedNote}
    <p class="jc-psc-note">This is an automated estimate for information only and is not legal advice. A qualified lawyer should confirm the heirs, the estate value, any debts, funeral expenses or a valid bequest (capped at 1/3 of the estate after debts and funeral expenses) before any distribution.</p>
  `;
}

function renderForm(card) {
  card.classList.add("jc-psc-card");
  card.innerHTML = `
    <div class="jc-psc-head">
      <span class="jc-psc-badge">Free tool</span>
      <strong>Succession &amp; Inheritance Calculator</strong>
      <p>Choose the applicable law profile first. Only the verified Hanafi/Sunni nuclear-family profile currently produces an automated estimate. No sign-in needed, and nothing you enter here is saved.</p>
    </div>

    <div class="jc-psc-form">
      <div class="jc-psc-group jc-psc-span2 jc-psc-law-panel">
        <div class="jc-psc-group-title">1. Law profile</div>
        <div class="jc-psc-field">
          <label for="psc-law-mode">Personal law / fiqh school</label>
          <select id="psc-law-mode" class="jc-psc-select">${SUCCESSION_RULE_MODES.map((mode) => `<option value="${esc(mode.id)}" ${mode.status !== "enabled" ? "data-review-only=true" : ""}>${esc(mode.label)}${mode.status !== "enabled" ? " — review only" : ""}</option>`).join("")}</select>
          <span id="psc-law-status" class="jc-psc-hint"></span>
        </div>
      </div>
      <div class="jc-psc-field jc-psc-span2">
        <div class="jc-psc-group-title">2. Estate basis</div>
        <label for="psc-estate">Net estate (PKR)</label>
        <input type="number" id="psc-estate" min="0" placeholder="e.g. 5000000">
        <span class="jc-psc-hint">After debts, funeral expenses and any valid bequest — leave blank to see percentages only.</span>
      </div>

      <div class="jc-psc-group">
        <div class="jc-psc-group-title">3. Spouse</div>
        <label class="jc-psc-check"><input type="checkbox" id="psc-husband"> Husband survives</label>
        <div class="jc-psc-field">
          <label for="psc-wives">Number of wives</label>
          <input type="number" id="psc-wives" min="0" max="4" value="0">
        </div>
      </div>

      <div class="jc-psc-group">
        <div class="jc-psc-group-title">4. Parents</div>
        <label class="jc-psc-check"><input type="checkbox" id="psc-father"> Father survives</label>
        <label class="jc-psc-check"><input type="checkbox" id="psc-mother"> Mother survives</label>
      </div>

      <div class="jc-psc-group jc-psc-span2">
        <div class="jc-psc-group-title">5. Children</div>
        <div class="jc-psc-row2">
          <div class="jc-psc-field">
            <label for="psc-sons">Number of sons</label>
            <input type="number" id="psc-sons" min="0" value="0">
          </div>
          <div class="jc-psc-field">
            <label for="psc-daughters">Number of daughters</label>
            <input type="number" id="psc-daughters" min="0" value="0">
          </div>
        </div>
      </div>
    </div>

    <button type="button" id="psc-calc-btn" class="jc-psc-btn">Calculate verified shares</button>
    <div id="psc-result"></div>
  `;
  const lawMode = card.querySelector("#psc-law-mode");
  const lawStatus = card.querySelector("#psc-law-status");
  const refreshLawStatus = () => {
    const mode = getSuccessionRuleMode(lawMode.value);
    const enabled = mode?.status === "enabled";
    lawStatus.textContent = enabled ? `${mode.scope}. Source-backed engine: ${mode.ruleSetVersion}.` : `${mode?.status === "review" ? "Review only" : "Unavailable"}. ${mode?.boundary || "No verified automated rule is available."}`;
    lawStatus.classList.toggle("jc-psc-review-text", !enabled);
    card.querySelector("#psc-calc-btn").disabled = !enabled;
  };
  lawMode.addEventListener("change", refreshLawStatus);
  refreshLawStatus();
  card.querySelector("#psc-husband").addEventListener("change", (e) => { card.querySelector("#psc-wives").disabled = e.target.checked; });
  card.querySelector("#psc-calc-btn").addEventListener("click", runCalculator);
}

function renderDisabledNotice(card) {
  card.innerHTML = `
    <strong>Succession &amp; Inheritance</strong>
    <p>Source-aware succession architecture is in place. The verified Hanafi/Sunni nuclear-family engine is the only active automated profile; other law families and fiqh schools remain separate review-only profiles until complete Pakistani rule registers are verified.</p>
    <p class="jc-psc-note">The public calculator for this tool is currently turned off. <a href="/#signup">Sign in to the workspace</a> to use succession calculation there instead.</p>
  `;
}

(async function initPublicSuccessionCalc() {
  const card = document.getElementById("succession");
  if (!card) return;
  let publicOn = true;
  try {
    const { data } = await window.jcSupabase.from("site_settings").select("tools_public_succession").eq("id", 1).maybeSingle();
    if (data && data.tools_public_succession === false) publicOn = false;
  } catch (_) { /* if the check fails, default to showing the calculator */ }
  if (publicOn) renderForm(card); else renderDisabledNotice(card);
})();
