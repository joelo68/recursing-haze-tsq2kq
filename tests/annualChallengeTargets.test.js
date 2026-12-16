import { test } from 'node:test';
import assert from 'node:assert/strict';
import { annualChallengeTarget, annualChallengeAchievement } from '../src/utils/annualChallengeTargets.js';
const target = (rows, base) => annualChallengeTarget(rows, 'cashTarget', 'challengeCashTarget', base);
test('uses base target for stores without a challenge in a mixed scope', () => {
  assert.equal(target([{cashTarget:100,challengeCashTarget:150},{cashTarget:200}],300),350);
});
test('omits challenge for absent, invalid, conflicting or incomplete authority', () => {
  assert.equal(target([{cashTarget:100}],100),null);
  assert.equal(target([{cashTarget:100,challengeCashTarget:90}],100),null);
  assert.equal(target([{cashTarget:100,challengeCashTarget:150},null],100),null);
  assert.equal(target([{cashTarget:100,challengeCashTarget:150,authorityConflict:true}],100),null);
  assert.equal(target([{cashTarget:100,challengeCashTarget:150}],200),null);
});

test('calculates challenge achievement without treating missing actuals as zero', () => {
  assert.equal(annualChallengeAchievement(210, 300),70);
  assert.equal(annualChallengeAchievement(0, 300),0);
  assert.equal(annualChallengeAchievement(null, 300),null);
  assert.equal(annualChallengeAchievement(100, null),null);
  assert.equal(annualChallengeAchievement(100, 0),null);
});
