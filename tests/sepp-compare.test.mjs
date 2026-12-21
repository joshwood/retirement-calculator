import test from 'node:test'
import assert from 'node:assert/strict'
import {examples, blank} from '../src/examples.js'
import {project} from '../src/engine.js'
import {compareSepp, initialSeppInputs} from '../src/sepp/compare.js'

const plan = examples.find(e => e.title === 'SEPP bridge at 52½').plan
const bridge = initialSeppInputs(plan, project(plan))

test('SEPP worksheet starts from one projected IRA and keeps the active plan unchanged', () => {
  const p = {...plan, accounts:[plan.accounts[3], plan.accounts[0]]}
  const before = structuredClone(p)
  const x = project(p)
  const inputs = initialSeppInputs(p, x)
  assert.equal(inputs.balance, 700000)
  assert.equal(inputs.payment, 36000)
  assert.equal(inputs.solveFor, 'balance')
  assert.equal(inputs.frequency, 'annual')
  assert.equal(inputs.firstPaymentMonth, '2033-01')
  assert.equal(inputs.birthMonth, '1980-07')
  inputs.payment = 20000
  inputs.suppliedRates.push({month:'2032-12', rate:6})
  compareSepp(inputs)
  assert.deepEqual(p, before)
  assert.deepEqual(initialSeppInputs(p, x), bridge)
})

test('SEPP defaults use projected retirement opening, preserve zero, and handle no IRA', () => {
  const p = examples[0].plan
  const x = project(p)
  const idx = p.accounts.findIndex(a => a.type === 'ira')
  const first = x.months.find(m => m.retired).accounts[idx]
  const inputs = initialSeppInputs(p, x)
  assert.equal(inputs.balance, Math.round(first.opening * 100) / 100)
  assert.notEqual(inputs.balance, p.accounts[idx].balance)
  first.opening = 0
  assert.equal(initialSeppInputs(p, x).balance, 0)
  assert.equal(inputs.payment, 20000)
  const empty = initialSeppInputs(blank, project(blank))
  assert.equal(empty.balance, 400000)
  assert.equal(empty.payment, 20000)
})

test('reverse comparison ignores stale valuation and converts a monthly target exactly once', () => {
  const rows = compareSepp({...bridge, balance:NaN, payment:20000, beneficiaryBirthMonth:'2099-01'})
  assert.deepEqual(rows.map(r => r.method), ['amortization','annuitization','rmd'])
  assert.deepEqual(rows.map(r => Math.round(r.quote.balance)), [321596,306133,668000])
  assert.equal(rows[2].quote.annualRecalculation, true)
  assert.deepEqual(compareSepp({...bridge, payment:3000, frequency:'monthly'}), compareSepp(bridge))
  for (const payment of [0, '', '3000', null, NaN]) {
    const invalid = compareSepp({...bridge, payment, frequency:'monthly'})
    assert.ok(invalid.every(r => r.error && !r.quote))
  }
})

test('forward comparison ignores hidden goal and isolates unsupported rates', () => {
  const q = {...bridge, solveFor:'payment', payment:NaN, frequency:'monthly'}
  const rows = compareSepp(q)
  assert.deepEqual(rows.map(r => Math.round(r.quote.payment)), [43533,45732,20958])
  for (const bad of [{rate:NaN}, {rate:6}, {suppliedRates:[{month:'2033-01', rate:6}]}]) {
    const result = compareSepp({...q, ...bad})
    assert.ok(result[0].error && result[1].error)
    assert.deepEqual(result[2], rows[2])
  }
  const future = compareSepp({...q, rate:6, allowAssumption:true})
  assert.equal(future[1].quote.rateSource, 'hypothetical')
  assert.equal(future[2].quote.rateSource, null)
})

test('rate comparisons expose independent annual ranges even for monthly targets', () => {
  const q = {...bridge, solveFor:'rate', rate:NaN}
  const [fixed, annuity, rmd] = compareSepp(q)
  assert.equal(fixed.quote.rate.toFixed(5), '3.52692')
  assert.ok(annuity.quote.rate > 0)
  assert.match(rmd.error, /interest rate/)
  const [a,b] = compareSepp({...q, frequency:'monthly', payment:3700})
  assert.deepEqual(a.range.map(Math.round), [20958,43533])
  assert.equal(b.quote.payment, 44400)
  const manual = compareSepp({...q, payment:100000, suppliedRates:[{month:'2032-12', rate:6}]})
  assert.ok(manual[0].range[1] > a.range[1])
  for (const invalid of [{firstPaymentMonth:''},{payment:0},{balance:NaN},{payment:Infinity}]) {
    const row = compareSepp({...q, ...invalid})[0]
    assert.ok(row.error && !row.range)
  }
})

test('table choices never substitute single life for incompatible or missing joint data', () => {
  const uniform = compareSepp({...bridge, table:'uniform'})
  assert.equal(uniform[0].quote.years, 45.6)
  assert.match(uniform[1].error, /single or joint/)
  assert.equal(uniform[2].quote.years, 45.6)
  assert.ok(compareSepp({...bridge, table:'joint'}).every(r => r.error))
  const joint = compareSepp({...bridge, table:'joint', beneficiaryBirthMonth:'1983-12'})
  assert.ok(joint.every(r => r.quote.beneficiaryAge === 50))
  assert.equal(joint[2].quote.years, 40.9)
})

test('a later first payment still values a projected account at January opening', () => {
  const midyear = {...plan, retire:'2033-09'}
  const x = project(midyear)
  const state = initialSeppInputs(midyear,x)
  assert.equal(state.balance,700000)
  assert.notEqual(state.balance, x.months[8].accounts[0].opening)
  const missing = initialSeppInputs({...midyear,start:'2033-03'}, {months:x.months.slice(2)})
  assert.ok(Number.isNaN(missing.balance))
  assert.ok(compareSepp(missing).every(row=>row.quote))
  assert.ok(compareSepp({...missing, solveFor:'payment'}).every(row=>row.error))
})
