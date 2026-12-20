import test from 'node:test'
import assert from 'node:assert/strict'
import {amortized} from '../src/sepp.js'
import {amortizationFactor, estimateSepp} from '../src/sepp/calculator.js'
import {annuityFactor} from '../src/sepp/data/mortality.js'
import {lifeExpectancy} from '../src/sepp/data/life.js'

const bridge = {birthMonth:'1980-07', firstPaymentMonth:'2033-01'}
const near = (actual, expected, tolerance = 1e-8) =>
  assert.ok(Math.abs(actual - expected) < tolerance, actual + ' vs ' + expected)

test('IRS SoSEPP Q&A 7, all three annual amounts and both fixed factors', () => {
  // https://www.irs.gov/retirement-plans/substantially-equal-periodic-payments
  const bob = {birthMonth:'1973-11', firstPaymentMonth:'2023-01', balance:400000, solveFor:'payment'}
  const rmd = estimateSepp({...bob, method:'rmd'})
  assert.equal(rmd.age, 50)
  assert.equal(rmd.years, 36.2)
  assert.equal(Math.round(rmd.payment), 11050)
  assert.equal(rmd.annualRecalculation, true)
  const fixed = estimateSepp({...bob, method:'amortization', rate:4})
  assert.equal(fixed.factor.toFixed(4), '18.9559')
  assert.equal(Math.round(fixed.payment), 21102)
  const annuity = estimateSepp({...bob, method:'annuitization', rate:4})
  assert.equal(annuity.factor.toFixed(4), '18.1568')
  assert.equal(Math.round(annuity.payment), 22030)
  assert.equal(annuity.years, null)
  assert.equal(annuity.annualRecalculation, false)
})

test('52½ bridge solves for an IRA valuation without asking for a balance', () => {
  const target = {...bridge, solveFor:'balance', payment:20000}
  const rmd = estimateSepp({...target, method:'rmd'})
  assert.equal(rmd.age, 53)
  assert.equal(rmd.balance, 668000)
  assert.equal(rmd.rate, null)
  const fixed = estimateSepp({...target, method:'amortization', rate:5})
  near(fixed.balance, 321596.147604335)
  const annuity = estimateSepp({...target, method:'annuitization', rate:5})
  near(annuity.balance, 306132.953352595)
  const inferred = estimateSepp({...bridge, method:'amortization', solveFor:'rate',
    balance:700000, payment:36000})
  near(inferred.rate, 3.526920077793)
  assert.equal(inferred.rateSource, 'standard')
})

test('fixed payment, balance and rate are reciprocal for all supported bases and endpoints', () => {
  const months = {birthMonth:'1974-07', firstPaymentMonth:'2027-01'}
  for (const method of ['annuitization','amortization']) {
    for (const table of method === 'annuitization' ? ['single','joint'] : ['single','joint','uniform']) {
      const inputs = {...months, method, table, beneficiaryBirthMonth:table === 'joint' ? '1979-01' : undefined}
      for (const rate of [0, 0.0001, 3.12345, 5, 5.22, 6.11]) {
        const balance = 700000.15
        const {payment} = estimateSepp({...inputs, solveFor:'payment', balance, rate})
        near(estimateSepp({...inputs, solveFor:'balance', payment, rate}).balance, balance)
        const solved = estimateSepp({...inputs, solveFor:'rate', balance, payment})
        near(solved.rate, rate)
        assert.equal(solved.rateSource, rate <= 5 ? 'standard' : 'published')
      }
    }
  }
})

test('RMD uses a chosen table, never a rate or combined account calculation', () => {
  const options = {...bridge, solveFor:'payment', method:'rmd', balance:456000}
  assert.equal(estimateSepp({...options, table:'uniform'}).payment, 10000)
  const joint = estimateSepp({...options, table:'joint', beneficiaryBirthMonth:'1983-12'})
  assert.equal(joint.beneficiaryAge, 50)
  assert.equal(joint.factor, 40.9)
  assert.throws(() => estimateSepp({...options, rate:4}), /interest rate/)
  assert.throws(() => estimateSepp({...options, solveFor:'rate', payment:10000}), /interest rate/)
  assert.throws(() => estimateSepp({...options, method:'annuitization', rate:4, table:'uniform'}), /mortality/)
})

test('published, manually supplied and hypothetical rates stay distinct and local to a quote', () => {
  const quote = {...bridge, solveFor:'payment', method:'amortization', balance:700000, rate:6}
  assert.throws(() => estimateSepp(quote), /unsupported/)
  const forecast = estimateSepp({...quote, allowAssumption:true})
  assert.equal(forecast.rateSource, 'hypothetical')
  assert.equal(forecast.window.maximum, 5)
  const custom = {month:'2032-12', rate:6.1}
  const manual = estimateSepp({...quote, suppliedRates:[custom]})
  assert.equal(manual.window.publishedMaximum, 5)
  assert.equal(manual.window.maximum, 6.1)
  assert.equal(manual.window.complete, false)
  assert.equal(manual.rateSource, 'manual')
  assert.throws(() => estimateSepp(quote), /unsupported/)
  for (const suppliedRates of [[custom,custom], [{...custom,month:'2033-01'}], [{...custom,rate:'6'}]]) {
    assert.throws(() => estimateSepp({...quote, suppliedRates}), /missing eligible/)
  }
  const known = {...quote, firstPaymentMonth:'2027-01'}
  assert.equal(estimateSepp(known).rateSource, 'published')
  assert.throws(() => estimateSepp({...known, rate:6.12, allowAssumption:true}), /exceeds/)
  assert.throws(() => estimateSepp({...known, suppliedRates:[{month:'2026-11', rate:7}]}), /missing eligible/)
})

test('invalid inputs, infeasible goals and unsupported start dates fail clearly', () => {
  const q = {...bridge, solveFor:'payment', method:'amortization', balance:700000, rate:5}
  for (const patch of [{birthMonth:'1973-07'}, {birthMonth:'2015-02'}, {birthMonth:'1980-13'},
    {firstPaymentMonth:'2022-12'}, {firstPaymentMonth:'2033-1'}, {table:'joint'}, {table:'uniform',beneficiaryBirthMonth:'1980-07'},
    {table:'joint',beneficiaryBirthMonth:'2034-05'}, {table:'unknown'}, {method:'wrong'},
    {solveFor:'total'}, {payment:1000}, {balance:undefined}, {balance:0}, {balance:'700000'},
    {rate:undefined}, {rate:-1}, {rate:NaN}, {rate:Infinity}]) {
    assert.throws(() => estimateSepp({...q,...patch}), RangeError)
  }
  assert.equal(estimateSepp({...q, birthMonth:'1973-08'}).age, 60)
  for (const method of ['amortization','annuitization']) {
    for (const payment of [1,100000]) {
      assert.throws(() => estimateSepp({...bridge, method, solveFor:'rate', balance:700000, payment}), /outside/)
    }
  }
  assert.throws(() => amortizationFactor(0, 0), RangeError)
})

test('legacy worksheet and independent end-of-year present value formula agree for every start age', () => {
  for (let age=18; age<=60; age++) {
    for (const rate of [0, 0.25, 4, 5]) {
      const {years, payment, principal} = amortized(age, 700000, rate, 36000)
      const factor = rate ? (1 - (1 + rate / 100) ** -years) / (rate / 100) : years
      near(payment, 700000 / factor, 1e-6)
      near(principal, 36000 * factor, 1e-6)
    }
  }
})

test('mortality probabilities reproduce Single and Uniform divisors for all start ages', () => {
  // Treasury Decision 9930, section III. The 11/24 adjustment applies only
  // when reconstructing life expectancies, never to annual SEPP payments.
  for (let age=18; age<=60; age++) {
    assert.equal(+(annuityFactor(age, 0) + 11/24).toFixed(1), lifeExpectancy('single', age))
    assert.equal(+(annuityFactor(age, 0, age-10) + 11/24).toFixed(1), lifeExpectancy('uniform', age))
    for (let other=0; other<=120; other++) {
      // Published probabilities have six decimals and divisors just one.
      near(annuityFactor(age, 0, other) + 11/24, lifeExpectancy('joint', age, other), 0.051)
    }
  }
})

test('re-entering cents preserves rate boundaries without accepting an extra cent', () => {
  const solve = { ...bridge, balance:700000, solveFor:'rate', method:'amortization' }
  assert.equal(estimateSepp({...solve, payment:43532.86}).rate, 5)
  assert.throws(() => estimateSepp({...solve, payment:43532.87}), /outside/)
  assert.equal(estimateSepp({...solve, payment:20958.08}).rate, 0)
  assert.throws(() => estimateSepp({...solve, payment:20958.07}), /outside/)
  const example = {birthMonth:'1975-01', firstPaymentMonth:'2027-01', method:'annuitization', balance:700000}
  const {payment} = estimateSepp({...example, solveFor:'payment', rate:5})
  const result = estimateSepp({...example, payment, solveFor:'rate'})
  assert.equal(result.rate, 5)
  assert.equal(result.rateSource, 'standard')
})
