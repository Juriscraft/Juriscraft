// Shared, deterministic legal calculator primitives.
// No database access, legal inference, or unsupported default rules belongs here.

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function asUtcDate(value) {
  if (value instanceof Date) {
    return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
  }
  if (typeof value !== "string" || !ISO_DATE_RE.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date : null;
}

export function parseLegalDate(value) {
  const date = asUtcDate(value);
  return date ? { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate(), date } : null;
}

function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function anniversaryOnOrBefore(dob, asOf, years) {
  const year = dob.getUTCFullYear() + years;
  const month = dob.getUTCMonth();
  const day = Math.min(dob.getUTCDate(), daysInMonth(year, month + 1));
  return new Date(Date.UTC(year, month, day));
}

function addCalendarMonths(date, months) {
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1));
  target.setUTCDate(Math.min(date.getUTCDate(), daysInMonth(target.getUTCFullYear(), target.getUTCMonth() + 1)));
  return target;
}

export function calculateChronologicalAge(dateOfBirth, asOfDate) {
  const birth = asUtcDate(dateOfBirth);
  const asOf = asUtcDate(asOfDate);
  if (!birth || !asOf) return { ok: false, error: "Enter valid dates in YYYY-MM-DD format." };
  if (asOf < birth) return { ok: false, error: "The calculation date cannot be before the date of birth." };

  let years = asOf.getUTCFullYear() - birth.getUTCFullYear();
  let anniversary = anniversaryOnOrBefore(birth, asOf, years);
  if (anniversary > asOf) {
    years -= 1;
    anniversary = anniversaryOnOrBefore(birth, asOf, years);
  }
  const afterYears = addCalendarMonths(anniversary, 0);
  let months = 0;
  let cursor = afterYears;
  while (true) {
    const next = addCalendarMonths(cursor, 1);
    if (next > asOf) break;
    cursor = next;
    months += 1;
    if (months === 11) break;
  }
  const days = Math.floor((asOf.getTime() - cursor.getTime()) / 86400000);
  const totalDays = Math.floor((asOf.getTime() - birth.getTime()) / 86400000);
  return { ok: true, dateOfBirth, asOfDate, years, months, days, totalDays, anniversaryDate: cursor.toISOString().slice(0, 10) };
}

export function calculateMajorityReference(dateOfBirth, asOfDate, guardianOrCourtOfWards = false) {
  const birth = asUtcDate(dateOfBirth);
  const asOf = asUtcDate(asOfDate);
  if (!birth || !asOf) return { ok: false, error: "Enter valid dates in YYYY-MM-DD format." };
  const statutoryYears = guardianOrCourtOfWards ? 21 : 18;
  const majorityDate = anniversaryOnOrBefore(birth, asOf, statutoryYears);
  return {
    ok: true,
    statutoryYears,
    majorityDate: majorityDate.toISOString().slice(0, 10),
    reached: asOf >= majorityDate,
    reference: "Majority Act, 1875, sections 3–4",
    warning: "This is a general statutory majority reference, not a determination of eligibility for marriage, employment, education, litigation, licensing, or any other legal purpose."
  };
}

export const VERIFIED_COURT_FEE_RULES = Object.freeze([
  {
    id: "punjab-family-courts-section-19-fixed",
    jurisdiction: "Punjab",
    court: "Family Court",
    proceedingTypes: ["Plaint", "Memorandum of appeal"],
    fee: 15,
    currency: "PKR",
    mode: "fixed",
    citation: "West Pakistan Family Courts Act, 1964, section 19",
    sourceUrl: "https://www.punjablaws.gov.pk/lawspdf/177.pdf",
    verifiedOn: "2026-12-10",
    warning: "This narrow fixed-fee rule does not establish fees for other courts, proceedings, jurisdictions, stamps, process fees, or ancillary applications."
  }
]);

export function calculateCourtFee({ jurisdiction, court, proceedingType, valuation } = {}) {
  const rule = VERIFIED_COURT_FEE_RULES.find((candidate) => candidate.jurisdiction === jurisdiction && candidate.court === court && candidate.proceedingTypes.includes(proceedingType));
  if (!rule) return { ok: false, status: "unsupported", error: "No verified court-fee rule is available for this combination. Professional verification is required." };
  if (valuation !== undefined && valuation !== "" && (!Number.isFinite(Number(valuation)) || Number(valuation) < 0)) {
    return { ok: false, status: "invalid", error: "Valuation must be a non-negative number when supplied." };
  }
  return { ok: true, status: "calculated", amount: rule.fee, currency: rule.currency, rule, valuation: valuation === "" ? null : Number(valuation || 0), breakdown: [`Rule mode: ${rule.mode}`, `Fixed statutory fee: ${rule.currency} ${rule.fee.toLocaleString("en-PK")}`] };
}

export function calculateLimitation({ jurisdiction, provision, causeOfActionDate, periodDays, filingDate } = {}) {
  const required = [jurisdiction, provision, causeOfActionDate, periodDays];
  if (required.some((value) => value === undefined || value === null || String(value).trim() === "")) {
    return { ok: false, status: "incomplete", error: "Select a jurisdiction, provision, cause-of-action date, and an explicitly verified period." };
  }
  const start = asUtcDate(causeOfActionDate);
  const days = Number(periodDays);
  if (!start || !Number.isInteger(days) || days < 0) return { ok: false, status: "invalid", error: "Use a valid date and a whole-number period in days." };
  // Deliberately requires a caller-provided, verified period. The application does not infer one.
  const lastDate = new Date(start.getTime() + days * 86400000);
  const result = { ok: true, status: "calculated", jurisdiction, provision, startingDate: causeOfActionDate, periodDays: days, lastDate: lastDate.toISOString().slice(0, 10), filingDate: filingDate || null, warning: "The period supplied here must come from a verified rule. No exclusions, extensions, disability, acknowledgement, appeal, holiday, or amendment treatment is inferred." };
  if (filingDate) {
    const filed = asUtcDate(filingDate);
    if (!filed) return { ok: false, status: "invalid", error: "Enter a valid filing date." };
    result.filingAssessment = filed <= lastDate ? "Filing date is on or before the supplied last date." : "Filing date is after the supplied last date; professional review is required.";
  }
  return result;
}

// Date-math for a limitation_rules row fetched from Supabase (duration_value +
// duration_unit in days/months/years). Exclusion days (e.g. Section 12 certified-copy
// time) are always an explicit, caller-supplied number — never inferred or silently
// applied — consistent with calculateLimitation() above.
export function calculateLimitationFromRule({ startingPointDate, durationValue, durationUnit, exclusionDays, filingDate } = {}) {
  const start = asUtcDate(startingPointDate);
  if (!start) return { ok: false, status: "invalid", error: "Enter a valid starting-point date." };
  const value = Number(durationValue);
  if (!Number.isInteger(value) || value <= 0) return { ok: false, status: "invalid", error: "The rule's duration value must be a positive whole number." };
  if (!["days", "months", "years"].includes(durationUnit)) return { ok: false, status: "invalid", error: "Unrecognized duration unit." };

  let rawExpiry;
  if (durationUnit === "days") rawExpiry = new Date(start.getTime() + value * 86400000);
  else if (durationUnit === "months") rawExpiry = addCalendarMonths(start, value);
  else rawExpiry = new Date(Date.UTC(start.getUTCFullYear() + value, start.getUTCMonth(), Math.min(start.getUTCDate(), daysInMonth(start.getUTCFullYear() + value, start.getUTCMonth() + 1))));

  let exclusion = 0;
  if (exclusionDays !== undefined && exclusionDays !== null && String(exclusionDays).trim() !== "") {
    exclusion = Number(exclusionDays);
    if (!Number.isInteger(exclusion) || exclusion < 0) return { ok: false, status: "invalid", error: "Exclusion days must be a non-negative whole number." };
  }
  const expiryDate = new Date(rawExpiry.getTime() + exclusion * 86400000);

  const result = {
    ok: true,
    status: "calculated",
    startingPointDate,
    durationValue: value,
    durationUnit,
    exclusionDaysApplied: exclusion,
    rawExpiryDate: rawExpiry.toISOString().slice(0, 10),
    expiryDate: expiryDate.toISOString().slice(0, 10),
    filingDate: filingDate || null
  };
  if (filingDate) {
    const filed = asUtcDate(filingDate);
    if (!filed) return { ok: false, status: "invalid", error: "Enter a valid filing date." };
    result.filingAssessment = filed <= expiryDate ? "Filing date is within the calculated limitation period." : "Filing date is after the calculated expiry date.";
  }
  return result;
}

export function calculateDateInterval(startDate, endDate, inclusive = false) {
  const start = asUtcDate(startDate);
  const end = asUtcDate(endDate);
  if (!start || !end) return { ok: false, error: "Enter valid start and end dates." };
  if (end < start) return { ok: false, error: "The end date cannot be before the start date." };
  const exclusiveDays = Math.floor((end.getTime() - start.getTime()) / 86400000);
  const totalDays = exclusiveDays + (inclusive ? 1 : 0);
  return { ok: true, startDate, endDate, inclusive, totalDays, weeks: Math.floor(totalDays / 7), remainingDays: totalDays % 7 };
}

export function addCalendarDays(startDate, dayCount) {
  const start = asUtcDate(startDate);
  const days = Number(dayCount);
  if (!start || !Number.isInteger(days)) return { ok: false, error: "Enter a valid date and a whole-number day offset." };
  const result = new Date(start.getTime() + days * 86400000);
  return { ok: true, startDate, dayCount: days, resultDate: result.toISOString().slice(0, 10), warning: "This is calendar arithmetic only. It does not account for court holidays, limitation exclusions, extensions, or filing-office practice." };
}

export function analyzeDocumentText(text = "") {
  const value = String(text);
  const trimmed = value.trim();
  const words = trimmed ? trimmed.split(/\s+/u).length : 0;
  const lines = value ? value.split(/\r?\n/u).length : 0;
  const paragraphs = trimmed ? trimmed.split(/\n\s*\n/u).length : 0;
  return { ok: true, characters: value.length, charactersWithoutSpaces: value.replace(/\s/gu, "").length, words, lines, paragraphs, estimatedPages: Math.max(0, Math.ceil(words / 500)) };
}
