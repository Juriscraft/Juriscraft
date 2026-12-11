import test from "node:test";
import assert from "node:assert/strict";
import {
  calcMuslimIntestate,
  computeSuccessionEstate,
} from "../scripts/features/succession-calculator.js";
import {
  getDefaultSuccessionRuleMode,
  getSuccessionRuleMode,
  isCalculableSuccessionMode,
} from "../scripts/features/succession-rule-registry.js";

const heir = (id, relation) => ({ id, relation });
const numericShare = (share) => share.n / share.d;

function totalPerHeir(result) {
  return Object.values(result.perHeir).reduce((sum, share) => sum + numericShare(share), 0);
}

test("exposes only the verified Hanafi nuclear profile as an active calculator mode", () => {
  const active = getDefaultSuccessionRuleMode();
  assert.equal(active.id, "muslim-hanafi-nuclear-v1");
  assert.equal(isCalculableSuccessionMode(active.id, "intestate"), true);
  assert.equal(isCalculableSuccessionMode("muslim-shia-ja-fari", "intestate"), false);
  assert.equal(isCalculableSuccessionMode("hindu-personal-law-review", "intestate"), false);
  assert.equal(getSuccessionRuleMode("jewish-personal-law-review").status, "review");
});

test("applies Umariyyatain shares for husband and both parents", () => {
  const result = calcMuslimIntestate([
    heir("husband-1", "husband"),
    heir("father-1", "father"),
    heir("mother-1", "mother"),
  ]);

  assert.equal(result.is_calculable, true);
  assert.deepEqual(result.perHeir["husband-1"], { n: 1, d: 2 });
  assert.deepEqual(result.perHeir["mother-1"], { n: 1, d: 6 });
  assert.deepEqual(result.perHeir["father-1"], { n: 1, d: 3 });
  assert.equal(totalPerHeir(result), 1);
});

test("keeps child shares within the estate and records canonical share types", () => {
  const result = calcMuslimIntestate([
    heir("wife-1", "wife"),
    heir("father-1", "father"),
    heir("mother-1", "mother"),
    heir("son-1", "son"),
    heir("daughter-1", "daughter"),
  ]);

  assert.equal(result.is_calculable, true);
  assert.equal(totalPerHeir(result), 1);
  assert.equal(result.perHeirType["wife-1"], "fixed");
  assert.equal(result.perHeirType["son-1"], "residuary");
  assert.equal(result.perHeirType["daughter-1"], "residuary");
  assert.equal(numericShare(result.perHeir["son-1"]), numericShare(result.perHeir["daughter-1"]) * 2);
});

test("blocks unsupported or duplicate parent input instead of guessing", () => {
  const unsupported = calcMuslimIntestate([heir("sibling-1", "full_brother")]);
  assert.equal(unsupported.is_calculable, false);
  assert.match(unsupported.warnings[0], /only covers spouse, parents, sons and daughters/i);

  const duplicateParent = calcMuslimIntestate([
    heir("father-1", "father"),
    heir("father-2", "father"),
  ]);
  assert.equal(duplicateParent.is_calculable, false);
  assert.match(duplicateParent.warnings[0], /only one father/i);
});

test("calculates the distributable estate and the one-third bequest cap", () => {
  const result = computeSuccessionEstate([
    { item_type: "asset", amount: 1000 },
    { item_type: "liability", amount: 100 },
    { item_type: "funeral_expense", amount: 50 },
    { item_type: "bequest", amount: 300 },
    { item_type: "prior_gift", amount: 200 },
  ]);

  assert.equal(result.assets, 1000);
  assert.equal(result.bequestCapBase, 850);
  assert.equal(result.bequestCap, 850 / 3);
  assert.equal(result.bequestExceedsCap, true);
  assert.equal(result.netEstate, 550);
  assert.equal(result.priorGifts, 200);
});
