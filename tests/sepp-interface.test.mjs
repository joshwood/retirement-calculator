import test from 'node:test'
import assert from 'node:assert/strict'
import {methodResults, seppMarkup} from '../src/sepp.js'
import {compareSepp} from '../src/sepp/compare.js'

const sample = {birthMonth:'1980-07',firstPaymentMonth:'2033-01',solveFor:'balance',
  payment:20000,frequency:'annual',table:'single',rate:5,balance:700000}
const markup = state => methodResults(state, compareSepp(state), 'amortization')

test('planner compares balances and labels variable payments without changing the active IRA', () => {
  const html = markup(sample)
  for (const value of ['$321,596.15', '$306,132.95', '$668,000.00', 'First year only']) assert.ok(html.includes(value))
  assert.equal(html.match(/aria-pressed="true"/g).length,1)
  assert.ok(!html.includes('700,000'))
  const fields = seppMarkup(sample,[{name:'<img src=x> & reserve',index:0}])
  assert.ok(fields.includes('&lt;img src=x&gt; &amp; reserve'))
  assert.doesNotMatch(fields, /<img|data-do="apply"/)
})

test('ineligible or invalid estimates do not present an apparently valid amount', () => {
  const uniform = markup({...sample,table:'uniform'})
  assert.doesNotMatch(uniform,/data-method="annuitization"/)
  assert.match(uniform,/Choose single or joint/)
  const rate = markup({...sample,solveFor:'rate'})
  assert.match(rate,/Available annual income ranges/)
  assert.match(rate,/RMD method does not use an interest rate/)
  assert.doesNotMatch(rate,/data-method=/)
  assert.doesNotMatch(markup({...sample,payment:NaN}),/sp-track|NaN|Infinity/)
  assert.match(markup({...sample,rate:7,allowAssumption:true}),/Hypothetical rate/)
})
