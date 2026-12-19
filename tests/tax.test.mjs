import test from 'node:test';
import assert from 'node:assert/strict';
import { tax, rmdAge, divisor } from '../src/tax.js';

function near(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-6, `Expected ${expected}, got ${actual}`);
}

test('2026 and 2027 ordinary bracket boundaries match IRS rate schedules', () => {
  for (const [year, filing, deduction, cases] of [
    [2026, 'single', 16100, [[12400, 1240], [50400, 5800], [105700, 17966]]],
    [2026, 'joint', 32200, [[100800, 11600], [403550, 82048], [768700, 206583.5]]],
    [2027, 'single', 16600, [[12800, 1280], [52025, 5987], [109125, 18549],
      [208325, 42357], [264550, 60349], [661375, 199237.75], [662375, 199607.75]]],
    [2027, 'joint', 33200, [[25600, 2560], [104050, 11974], [218250, 37098],
      [416650, 84714], [529100, 120698], [793650, 213290.5], [794650, 213660.5]]],
  ]) {
    for (const [income, expected] of cases)
      near(tax({ year, filing, ordinary: income + deduction }).total, expected);
  }
});

test('ACA MAGI includes untaxed Social Security, federal AGI does not', () => {
  const benefits = { year: 2027, ss: 24000 };
  const below = tax({ ...benefits, ordinary: 13000 });
  near(below.taxableSS, 0);
  near(below.agi, 13000);
  near(below.magi, 37000);
  near(tax({ ...benefits, ordinary: 18000 }).taxableSS, 2500);
  near(tax({ ...benefits, ordinary: 18000, gains: 6000 }).taxableSS, 6200);
  near(tax({ ...benefits, ordinary: 90000 }).taxableSS, 20400);
  near(tax({ ...benefits, filing: 'joint', ordinary: 33500 }).taxableSS, 7275);
  near(tax({ ordinary: 33200, ss: 2000 }).taxableSS, 1170);
});

test('senior deduction phases out per person, expires in 2029, uses AGI', () => {
  const one = { year: 2027, age: 65 };
  near(tax({ ...one, ordinary: 75000 }).deduction, 24700);
  near(tax({ ...one, ordinary: 85000 }).deduction, 24100);
  near(tax({ ...one, ordinary: 175000 }).deduction, 18700);
  near(tax({ ...one, ordinary: 55000, ss: 22000 }).deduction, 24700);
  const both = { year: 2026, filing: 'joint', age: 67, ordinary: 160000 };
  near(tax(both).deduction, 46300);
  near(tax({ ...both, spouseAge: 60 }).deduction, 39250);
  near(tax({ ...one, year: 2028, inflation: 3 }).deduction, 18700 * 1.03 + 6000);
  near(tax({ ...one, year: 2029, inflation: 3 }).deduction, 18700 * 1.03 ** 2);
});

test('preferential gains use remaining deduction and stack above ordinary income', () => {
  near(tax({ year: 2026, gains: 65550 }).gainsTax, 0);
  near(tax({ year: 2026, gains: 66550 }).gainsTax, 150);
  near(tax({ year: 2027, filing: 'joint', gains: 136300 }).gainsTax, 150);
  const stacked = tax({ year: 2027, ordinary: 66600, gains: 11050 });
  near(stacked.ordinaryTax, 5744);
  near(stacked.gainsTax, 1500);
  near(tax({ year: 2027, ordinary: 579800, gains: 10000 }).gainsTax, 2000);
  // At the common edge of the ordinary 12% bracket and preferential 15%
  // bracket, all-ordinary tax can cost less and caps the preferential amount.
  near(tax({ year: 2027, ordinary: 67650, gains: 500 }).gainsTax, 60);
});

test('investment income surtax limited to investment portion or excess income', () => {
  const high = { year: 2027, ordinary: 205000, investmentOrdinary: 5000, gains: 2000 };
  near(tax(high).niit, 266);
  near(tax({ ...high, investmentOrdinary: 0 }).niit, 76);
  near(tax({ ...high, ordinary: 199000 }).niit, 38);
  near(tax({ ...high, filing: 'joint' }).niit, 0);
  near(tax({ ...high, filing: 'joint', ordinary: 250000 }).niit, 76);
});

test('taxable reserve interest affects AGI, ordinary tax and flat state estimate', () => {
  const base = { year: 2027, ordinary: 50000, state: 4 };
  const withInterest = tax({ ...base, ordinary: 54000, investmentOrdinary: 4000 });
  near(withInterest.agi, 54000);
  near(withInterest.stateTax, 2160);
  near(withInterest.total - tax(base).total, 640);
  near(tax({ year: 2027, ordinary: 4000, investmentOrdinary: 4000 }).total, 0);
});

test('inflation affects future brackets and deductions, not SS or NIIT thresholds', () => {
  const scale = 1.04 ** 10;
  const future = { year: 2037, inflation: 4 };
  near(tax({ ...future, ordinary: (16600 + 52025) * scale }).total, 5987 * scale);
  near(tax({ ...future, gains: (16600 + 51050) * scale }).gainsTax, 0);
  near(tax({ ...future, ss: 24000, ordinary: 18000 }).taxableSS, 2500);
  near(tax({ ...future, ordinary: 200000, gains: 1000 }).niit, 38);
});

test('RMD cohorts and Table III use attained age and prior December balance', () => {
  assert.equal(rmdAge(1948), 70.5);
  assert.equal(rmdAge(1950), 72);
  assert.equal(rmdAge(1951), 73);
  assert.equal(rmdAge(1959), 73);
  assert.equal(rmdAge(1960), 75);
  near(265000 / divisor(73), 10000);
  near(246000 / divisor(75.75), 10000);
  near(divisor(90), 12.2);
  near(divisor(100), 6.4);
  near(divisor(120), 2);
  near(divisor(125), 2);
  for (let age = 72; age < 120; age++) assert.ok(divisor(age) > divisor(age + 1));
});
