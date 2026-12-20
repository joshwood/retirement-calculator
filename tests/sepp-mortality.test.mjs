import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {annuityFactor, mortalityRates} from '../src/sepp/data/mortality.js'

test('Table 4 contains all 121 annual mortality rates in age order', () => {
  // Digest of the six-decimal IRS TD 9930 probabilities, ages 0–120.
  const values = mortalityRates.map(q => q.toFixed(6)).join(',')
  assert.equal(mortalityRates.length, 121)
  assert.equal(createHash('sha256').update(values).digest('hex'),
    '11c599d544f2261f79982e55ed910bf9329491c232dc8613fae7d1c5b51d20eb')
})

test('IRS SoSEPP FAQ 7, Bob’s fixed annuitization example', () => {
  const factor = annuityFactor(50, 4)
  assert.equal(factor.toFixed(4), '18.1568')
  assert.equal(Math.round(400000 / factor), 22030)
})

// Independently value the three possible states at each year-end, working
// backwards from the last published age. Each surviving state pays $1 plus
// its remaining annuity. When neither survives the payment is zero.
function backwardValue(a, b, rate) {
  const divisor = 1 + rate / 100
  let first = 0, second = 0, both = 0
  for (let t = 120 - Math.min(a, b); t >= 0; t--) {
    const x = mortalityRates[a + t] ?? 1
    const y = mortalityRates[b + t] ?? 1
    both = ((1 - x) * y * (1 + first) + x * (1 - y) * (1 + second)
      + (1 - x) * (1 - y) * (1 + both)) / divisor
    first = (1 - x) * (1 + first) / divisor
    second = (1 - y) * (1 + second) / divisor
  }
  return {first, both}
}

test('single and joint annuitization agree with backward state valuation', () => {
  for (const rate of [0, 0.01, 4, 5, 5.28]) {
    for (const [age, beneficiary] of [[50, 50], [53, 43], [59, 0], [26, 77], [120, 115]]) {
      const {first, both} = backwardValue(age, beneficiary, rate)
      assert.ok(Math.abs(annuityFactor(age, rate) - first) < 1e-12)
      assert.ok(Math.abs(annuityFactor(age, rate, beneficiary) - both) < 1e-12)
      assert.ok(Math.abs(annuityFactor(beneficiary, rate, age) - both) < 1e-12)
    }
  }
})

test('last mortality row supplies one final year of survival for each life', () => {
  assert.equal(annuityFactor(120, 0), 0.6)
  assert.equal(annuityFactor(120, 0, 120), 0.84)
  assert.equal(annuityFactor(120, 0, 119), 0.84 + 0.36)
})

test('annuitization rejects invalid table ages and rates', () => {
  for (const age of [-1, 121, 52.5, NaN, '53', null]) {
    assert.throws(() => annuityFactor(age, 5), RangeError)
    assert.throws(() => annuityFactor(50, 5, age), RangeError)
  }
  for (const rate of [-1, NaN, Infinity, '4', null, undefined]) {
    assert.throws(() => annuityFactor(50, rate), RangeError)
  }
})
