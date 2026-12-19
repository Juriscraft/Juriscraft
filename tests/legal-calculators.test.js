import test from "node:test";
import assert from "node:assert/strict";
import { calculateChronologicalAge, calculateMajorityReference, calculateCourtFee, calculateLimitation, calculateLimitationFromRule, calculateDateInterval, addCalendarDays, analyzeDocumentText } from "../scripts/features/legal-calculators.js";

test("age calculator handles birthday and month boundaries", () => {
  const result = calculateChronologicalAge("2000-01-31", "2024-02-29");
  assert.equal(result.ok, true);
  assert.deepEqual({ years: result.years, months: result.months, days: result.days }, { years: 24, months: 1, days: 0 });
});

test("age calculator rejects an as-of date before birth", () => {
  const result = calculateChronologicalAge("2020-01-01", "2019-12-31");
  assert.equal(result.ok, false);
});

test("majority reference distinguishes the 18 and 21 year cases", () => {
  const general = calculateMajorityReference("2008-02-29", "2026-02-28", false);
  const guardian = calculateMajorityReference("2008-02-29", "2026-02-28", true);
  assert.equal(general.majorityDate, "2026-02-28");
  assert.equal(general.reached, true);
  assert.equal(guardian.majorityDate, "2029-02-28");
  assert.equal(guardian.reached, false);
});

test("court fee calculator returns only the verified Punjab Family Court fixed rule", () => {
  const result = calculateCourtFee({ jurisdiction: "Punjab", court: "Family Court", proceedingType: "Plaint", valuation: "250000.50" });
  assert.equal(result.ok, true);
  assert.equal(result.amount, 15);
  assert.equal(result.rule.mode, "fixed");
  assert.equal(calculateCourtFee({ jurisdiction: "Sindh", court: "Family Court", proceedingType: "Plaint" }).status, "unsupported");
});

test("court fee calculator rejects negative valuation", () => {
  const result = calculateCourtFee({ jurisdiction: "Punjab", court: "Family Court", proceedingType: "Plaint", valuation: "-1" });
  assert.equal(result.status, "invalid");
});

test("limitation calculator requires an explicitly supplied period and does not infer one", () => {
  assert.equal(calculateLimitation({ jurisdiction: "Punjab", provision: "Unverified" }).status, "incomplete");
  const result = calculateLimitation({ jurisdiction: "Punjab", provision: "Verified provision", causeOfActionDate: "2026-01-01", periodDays: "30", filingDate: "2026-01-31" });
  assert.equal(result.ok, true);
  assert.equal(result.lastDate, "2026-01-31");
  assert.match(result.filingAssessment, /on or before/);
});

test("rule-based limitation calculator handles days, months, and years durations", () => {
  const days = calculateLimitationFromRule({ startingPointDate: "2026-01-01", durationValue: 30, durationUnit: "days" });
  assert.equal(days.ok, true);
  assert.equal(days.expiryDate, "2026-01-31");

  const months = calculateLimitationFromRule({ startingPointDate: "2026-01-31", durationValue: 1, durationUnit: "months" });
  assert.equal(months.ok, true);
  assert.equal(months.expiryDate, "2026-02-28");

  const years = calculateLimitationFromRule({ startingPointDate: "2024-02-29", durationValue: 1, durationUnit: "years" });
  assert.equal(years.ok, true);
  assert.equal(years.expiryDate, "2025-02-28");
});

test("rule-based limitation calculator applies explicit exclusion days without inferring them", () => {
  const withExclusion = calculateLimitationFromRule({ startingPointDate: "2026-01-01", durationValue: 30, durationUnit: "days", exclusionDays: "10" });
  assert.equal(withExclusion.ok, true);
  assert.equal(withExclusion.rawExpiryDate, "2026-01-31");
  assert.equal(withExclusion.exclusionDaysApplied, 10);
  assert.equal(withExclusion.expiryDate, "2026-02-10");

  const noExclusion = calculateLimitationFromRule({ startingPointDate: "2026-01-01", durationValue: 30, durationUnit: "days" });
  assert.equal(noExclusion.exclusionDaysApplied, 0);
  assert.equal(noExclusion.expiryDate, noExclusion.rawExpiryDate);
});

test("rule-based limitation calculator rejects invalid inputs and reports filing assessment", () => {
  assert.equal(calculateLimitationFromRule({ startingPointDate: "not-a-date", durationValue: 30, durationUnit: "days" }).ok, false);
  assert.equal(calculateLimitationFromRule({ startingPointDate: "2026-01-01", durationValue: 0, durationUnit: "days" }).ok, false);
  assert.equal(calculateLimitationFromRule({ startingPointDate: "2026-01-01", durationValue: 30, durationUnit: "fortnights" }).ok, false);
  assert.equal(calculateLimitationFromRule({ startingPointDate: "2026-01-01", durationValue: 30, durationUnit: "days", exclusionDays: "-5" }).ok, false);

  const onTime = calculateLimitationFromRule({ startingPointDate: "2026-01-01", durationValue: 30, durationUnit: "days", filingDate: "2026-01-20" });
  assert.match(onTime.filingAssessment, /within/);
  const late = calculateLimitationFromRule({ startingPointDate: "2026-01-01", durationValue: 30, durationUnit: "days", filingDate: "2026-02-15" });
  assert.match(late.filingAssessment, /after/);
});

test("date utility handles inclusive intervals and leap-year offsets", () => {
  const interval = calculateDateInterval("2024-02-28", "2024-03-01", true);
  assert.equal(interval.totalDays, 3);
  assert.deepEqual(addCalendarDays("2024-02-28", 2).resultDate, "2024-03-01");
  assert.equal(calculateDateInterval("2024-03-01", "2024-02-28").ok, false);
});

test("document utility counts words, paragraphs, lines, and characters locally", () => {
  const result = analyzeDocumentText("First legal note.\n\nSecond note.");
  assert.equal(result.words, 5);
  assert.equal(result.paragraphs, 2);
  assert.equal(result.lines, 3);
  assert.equal(result.estimatedPages, 1);
});
