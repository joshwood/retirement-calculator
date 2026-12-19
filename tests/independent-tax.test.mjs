import test from 'node:test'
import assert from 'node:assert/strict'
import { tax } from '../src/tax.js'

// Independently transcribed IRS rate schedules. Each bracket uses the IRS
// tax at the lower edge plus the rate on the excess. The production function
// accumulates tax across brackets instead.
// https://www.irs.gov/pub/irs-drop/rp-25-32.pdf §4.01, .03, .14
// https://www.irs.gov/pub/irs-drop/rp-26-35.pdf §3.01, .03, .15
const schedules = [
  { year:2026, filing:'single', standard:16100, extra:2050, zero:49450, fifteen:545500,
    lower:[0,12400,50400,105700,201775,256225,640600],
    base:[0,1240,5800,17966,41024,58448,192979.25] },
  { year:2026, filing:'joint', standard:32200, extra:1650, zero:98900, fifteen:613700,
    lower:[0,24800,100800,211400,403550,512450,768700],
    base:[0,2480,11600,35932,82048,116896,206583.50] },
  { year:2027, filing:'single', standard:16600, extra:2100, zero:51050, fifteen:563200,
    lower:[0,12800,52025,109125,208325,264550,661375],
    base:[0,1280,5987,18549,42357,60349,199237.75] },
  { year:2027, filing:'joint', standard:33200, extra:1700, zero:102100, fifteen:633600,
    lower:[0,25600,104050,218250,416650,529100,793650],
    base:[0,2560,11974,37098,84714,120698,213290.50] }
]
const rates = [10,12,22,24,32,35,37]
function reference(s, {age, spouseAge, ss, gains, ordinary, investmentOrdinary}) {
  const joint = s.filing === 'joint'
  function ordinaryCost(income) {
    const i = s.lower.findLastIndex(v => income >= v)
    return s.base[i] + rates[i]*(income-s.lower[i])/100
  }

  // IRS Publication 915, Worksheet 1. Gross benefits also enter Marketplace MAGI.
  const provisional = ordinary + gains + ss/2
  const stage1 = Math.max(0, provisional - (joint ? 32000 : 25000))
  const stage2 = Math.max(0, provisional - (joint ? 44000 : 34000))
  const taxableSS = Math.min(.85*ss, Math.min(ss/2, (stage1-stage2)*.5) + .85*stage2)
  const agi = ordinary + taxableSS + gains
  const magi = agi + ss - taxableSS

  // Schedule 1-A Part V. Excluded foreign income and similar adjustments
  // are outside this model, so the senior calculation starts with AGI.
  const bonus = Math.max(0, 6000-Math.max(0, agi-(joint ? 150000 : 75000))*.06)
  const deduction = s.standard + (age >= 65 ? s.extra+bonus : 0)
    + (joint && spouseAge >= 65 ? s.extra+bonus : 0)

  // IRS Publication 505, Worksheet 2-7. Split preferential income across
  // the three bands and compare the result with ordinary tax on all income.
  const taxable = Math.max(0, agi-deduction)
  const regular = Math.max(0, taxable-gains)
  const atZero = Math.min(taxable,s.zero) - Math.min(regular,s.zero)
  const residual = Math.min(taxable,gains) - atZero
  const atFifteen = Math.min(residual, Math.max(0,Math.min(taxable,s.fifteen)-regular-atZero))
  const atTwenty = residual-atFifteen
  const ordinaryTax = ordinaryCost(regular)
  const incomeTax = Math.min(ordinaryCost(taxable), ordinaryTax+.15*atFifteen+.2*atTwenty)
  const gainsTax = incomeTax-ordinaryTax

  // IRS Topic 559. The MAGI measure used for NIIT reduces to AGI here.
  const niit = Math.max(0, Math.min(agi-(joint ? 250000 : 200000), gains+investmentOrdinary))*.038
  const federal = incomeTax+niit
  return {taxableSS, agi, magi, deduction, taxable, ordinaryTax, gainsTax, niit, federal, total:federal}
}

test('400,000 seeded federal tax comparisons against independent 2026 and 2027 worksheets', t => {
  // Preserve seed, schedule order and draw order to replay the original audit.
  let seed = 484, samples = 0, maxError = 0
  const rand = size => Math.floor(((seed = (Math.imul(1664525,seed)+1013904223) >>> 0)/4294967296)*size)
  for (const s of schedules) {
    for (let i=0; i<100000; i++) {
      const age = rand(50)+45, spouseAge = rand(50)+45, ss = rand(100000)
      const gains = rand(i%3 === 0 ? 1000000 : 100000)
      const ordinary = rand(i%5 === 0 ? 1250000 : 125000)
      const investmentOrdinary = rand(ordinary)
      const inputs = {year:s.year, filing:s.filing, age, spouseAge, ss, gains, ordinary, investmentOrdinary}
      const expected = reference(s,inputs), actual = tax(inputs)
      for (const key in expected) {
        const delta = Math.abs(actual[key]-expected[key])
        if (!(delta < .005)) {
          assert.fail(JSON.stringify({inputs, key, expected:expected[key], actual:actual[key], sample:samples}))
        }
        maxError = Math.max(maxError,delta)
      }
      samples++
    }
  }
  assert.equal(samples,400000)
  t.diagnostic('Largest absolute difference in dollars across all checked fields was '+maxError)
})
